import { messagingReady,messagingConfig } from "@/lib/messaging/config";
import { q } from "@/lib/db";
import { env } from "@/lib/env";
import { handle } from "@/lib/http";
import { makeCtx } from "@/lib/tenant";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const e = env();
  const { tenant } = makeCtx();
  const rows = await q("SELECT id,awb,actor,action,detail,created_at FROM audit_log WHERE tenant=$1 ORDER BY id DESC LIMIT 200", [tenant]);
  const [counts] = await q(
    `SELECT (SELECT count(*)::int FROM tms_actions WHERE tenant=$1 AND status IN ('pending','unknown','reconcile')) AS pending_writes,
            (SELECT count(*)::int FROM conversations WHERE tenant=$1 AND status='escalated') AS escalated,
            (SELECT count(*)::int FROM conversations WHERE tenant=$1 AND mode='human') AS human,
            (SELECT updated_at FROM sync_state WHERE tenant=$1) AS last_sync`,
    [tenant],
  );
  return {
    rows,
    agent: {
      mode: e.DEMO_MODE ? "demo (mock TMS)" : "live TMS",
      llm: e.LLM_PROVIDER !== "none" && e.LLM_API_KEY && e.LLM_MODEL ? `${e.LLM_PROVIDER} fallback + rules + local ML` : "rules + offline learned classifier",
      evalApi: e.EVAL_API_ENABLED,
      messaging:messagingConfig().provider, messagingEnabled:messagingReady(),
      ...counts,
    },
  };
});
