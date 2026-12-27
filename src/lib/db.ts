import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { env } from "./env";

const globalPool = globalThis as unknown as { ndrPool?: Pool };

export function pool(): Pool {
  if (!globalPool.ndrPool) globalPool.ndrPool = new Pool({ connectionString: env().DATABASE_URL, max: 8 });
  return globalPool.ndrPool;
}

const active = new AsyncLocalStorage<PoolClient>();
export async function withDbClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const existing = active.getStore();
  if (existing) return fn(existing);
  const client = await pool().connect();
  try { return await active.run(client, () => fn(client)); } finally { client.release(); }
}

export async function q<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await (active.getStore() ?? pool()).query<T>(text, params)).rows;
}

export async function closeDb() {
  await globalPool.ndrPool?.end();
  globalPool.ndrPool = undefined;
}
