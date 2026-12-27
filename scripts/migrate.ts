import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { closeDb, pool } from "../src/lib/db";

export async function migrate() {
  const c = await pool().connect();
  try {
    await c.query("SELECT pg_advisory_lock(727272)");
    await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)");
    const dir = path.join(process.cwd(), "db/migrations");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
      if ((await c.query("SELECT 1 FROM schema_migrations WHERE name=$1", [f])).rowCount) continue;
      await c.query("BEGIN");
      await c.query(readFileSync(path.join(dir, f), "utf8"));
      await c.query("INSERT INTO schema_migrations VALUES ($1)", [f]);
      await c.query("COMMIT");
      console.log("applied", f);
    }
  } catch(e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    await c.query("SELECT pg_advisory_unlock(727272)");
    c.release();
  }
}

if (process.argv[1]?.endsWith("migrate.ts")) migrate().then(closeDb);
