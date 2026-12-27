import { withDbClient } from "../db";

export const LIMIT_PER_MINUTE = 28; // below the documented 30 to leave headroom
export class RateLimitedError extends Error {}

export type Limiter = (keyHash: string) => Promise<void>;
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Sliding window shared by every server instance through Postgres. */
export function dbLimiter(maxWaitMs: number): Limiter {
  return async (keyHash) => {
    const deadline = Date.now() + maxWaitMs;
    for (;;) {
      let waitMs = 0;
      await withDbClient(async (c) => {
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [keyHash]);
        await c.query("DELETE FROM tms_requests WHERE key_hash=$1 AND at < now() - interval '60 seconds'", [keyHash]);
        const r = await c.query(
          "SELECT count(*)::int AS n, extract(epoch FROM (min(at) + interval '60 seconds' - now())) * 1000 AS wait FROM tms_requests WHERE key_hash=$1",
          [keyHash],
        );
        if (r.rows[0].n < LIMIT_PER_MINUTE) await c.query("INSERT INTO tms_requests (key_hash) VALUES ($1)", [keyHash]);
        else waitMs = Math.max(200, Number(r.rows[0].wait));
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      }
      });
      if (!waitMs) return;
      if (Date.now() + waitMs > deadline) throw new RateLimitedError("TMS rate limit reached, try again shortly");
      await sleep(waitMs);
    }
  };
}
