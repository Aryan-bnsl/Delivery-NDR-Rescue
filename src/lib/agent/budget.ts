import { q } from "../db";

/** One reservation per cloud-provider attempt (including retries). Fails closed. */
export async function reserveCloudLlmAttempt(): Promise<boolean> {
  const raw=Number(process.env.LLM_MAX_DAILY_REQUESTS ?? 20);
  const limit=Number.isInteger(raw) ? Math.min(100, Math.max(0,raw)) : 0;
  if (!limit) return false;
  try {
    const rows=await q(`INSERT INTO llm_usage_budget(day,requests)
      VALUES ((now() AT TIME ZONE 'UTC')::date,1)
      ON CONFLICT(day) DO UPDATE SET requests=llm_usage_budget.requests+1
      WHERE llm_usage_budget.requests<$1 RETURNING requests`,[limit]);
    return rows.length===1;
  } catch {return false;}
}
