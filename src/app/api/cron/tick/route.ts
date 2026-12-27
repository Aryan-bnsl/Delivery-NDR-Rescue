import { q } from "@/lib/db";
import { cleanupSecurityRecords } from "@/lib/privacy";
import { processInbox, dispatchOutbox } from "@/lib/messaging/worker";
import { messagingReady } from "@/lib/messaging/config";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { handle, HttpError } from "@/lib/http";
import { retryPending, runOutreach, runReminders, syncNdr } from "@/lib/jobs";
import { makeCtx } from "@/lib/tenant";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Call every 5 minutes. Polling is required because the webhook drops events. */
export const GET = handle(async (req) => {
  const secret = env().CRON_SECRET;
  if (!secret || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) throw new HttpError(401, "Unauthorized");
  const ctx = makeCtx();
  const errors: string[] = [];
  const step = async <T,>(name: string, fn: () => Promise<T>) => fn().catch((e) => { errors.push(`${name}: ${(e as Error).name}`); return null; });
  return {
    messagingInbound: messagingReady()?await step("inbound",()=>processInbox(ctx)):null,
    retries: await step("retry", () => retryPending(ctx.tenant)),
    sync: await step("sync", () => syncNdr(ctx, 10)),
    outreach: await step("outreach", () => runOutreach(ctx, env().DEMO_MODE ? 100 : 10)),
    reminders: await step("reminders", () => runReminders(ctx.tenant)),
    messagingOutbound: messagingReady()?await step("outbound",()=>dispatchOutbox(ctx)):null,
    cleanup:await step("cleanup",cleanupSecurityRecords),
    evalRetry:await step("eval-retry",async()=>{const rows=await q<{tenant:string}>(`SELECT DISTINCT a.tenant FROM tms_actions a JOIN conversations c ON c.id=a.conversation_id WHERE c.source='eval' AND a.status IN ('unknown','pending') AND a.attempts<12 LIMIT 2`);return Promise.all(rows.filter(r=>r.tenant!==ctx.tenant).map(r=>retryPending(r.tenant)));}),
    errors,
  };
});
