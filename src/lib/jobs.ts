import { q,withDbClient } from "./db";
import { RateLimitedError } from "./tms/ratelimit";
import { env } from "./env";
import { decrypt } from "./crypto";
import { actionKey, performWrite, validatePayload } from "./actions";
import { addMessage, audit, getConversation, getShipmentRow, saveConversation, isOptedOut, upsertShipment, withConversationLock, withContactLock } from "./repo";
import { startConversation, OptedOutError } from "./agent/engine";
import { R } from "./agent/replies";
import { makeCtx, makeEvalCtx, type Ctx } from "./tenant";
import type { WriteKind } from "./tms/client";

/** Pull the open NDR feed a few pages at a time (the TMS allows 30 requests a minute). */
export async function syncNdr(ctx: Ctx, maxPages = 5) {
  return withDbClient(async client=>{
  const lockName="sync:"+ctx.tenant;
  const lock=await client.query("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS ok",[lockName]);
  if(!lock.rows[0].ok) return {synced:0,nextPage:null,busy:true};
  try {
  const [st] = await q<{ next_page: number }>("SELECT next_page FROM sync_state WHERE tenant=$1", [ctx.tenant]);
  let page: number | null = st?.next_page ?? 1;
  let synced = 0;
  for (let i = 0; i < maxPages && page; i++) {
    const res: Awaited<ReturnType<typeof ctx.tms.listNdr>> = await ctx.tms.listNdr(page, 50);
    for (const s of res.items) await upsertShipment(ctx.tenant, s);
    synced += res.items.length;
    page = res.nextPage;
    // saved after every page so a failure resumes here instead of starting over
    await q(
      `INSERT INTO sync_state (tenant,next_page,last_full_sync) VALUES ($1,$2,$3)
       ON CONFLICT (tenant) DO UPDATE SET next_page=$2, last_full_sync=COALESCE($3,sync_state.last_full_sync), updated_at=now()`,
      [ctx.tenant, page ?? 1, page ? null : new Date()],
    );
  }
  return { synced, nextPage: page };
  } finally {await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0))",[lockName])}
  });
}

export async function runOutreach(ctx: Ctx, limit = 25) {
  const rows = await q<{ awb: string }>(
    `SELECT s.awb FROM shipments s WHERE s.tenant=$1 AND s.recovery_outcome IS NULL
     AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.tenant=s.tenant AND c.awb=s.awb AND c.attempt_no=s.attempt_no)
     AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.tenant=s.tenant AND a.awb=s.awb AND a.action='outreach.suppressed')
     ORDER BY s.attempted_at ASC NULLS LAST LIMIT $2`,
    [ctx.tenant, limit],
  );
  let started = 0;
  for (const { awb } of rows) {
    try {
      if (await startConversation(ctx, awb, "outreach")) started++;
    } catch (e) {
      if(e instanceof RateLimitedError) break;
      if (!(e instanceof OptedOutError) && (e as Error).message !== "Customer contact unavailable; sync NDR feed first") throw e;
      await audit(ctx.tenant, "agent", "outreach.suppressed", {}, awb);
    }
  }
  return { started };
}

/** One reminder, ever. If that also goes unanswered, hand the case to the desk. */
export async function sendReminder(conversationId: string, force = true) {
  if (!(await getConversation(conversationId))) return { action: "skipped" as const };
  return withConversationLock(conversationId, async () => {
  const c = await getConversation(conversationId);
  if (!c || c.status !== "awaiting_customer" || c.mode !== "agent") return { action: "skipped" as const };
  if (!force && Date.now()-new Date(c.reminder_sent_at ?? c.created_at).getTime() < env().REMINDER_AFTER_MINUTES*60_000) return {action:"skipped" as const};
  const replied = await q("SELECT 1 FROM messages WHERE conversation_id=$1 AND role='customer'", [c.id]);
  if (replied.length) return { action: "skipped" as const };
  const ship = await getShipmentRow(c.tenant, c.awb);
  if (await isOptedOut(c.tenant, ship) || ship.attempt_no!==c.attempt_no) return { action: "skipped" as const };
  // atomic: two cron runs cannot both send it
  const claimed = await q("UPDATE conversations SET reminder_sent_at=now() WHERE id=$1 AND reminder_sent_at IS NULL RETURNING 1", [c.id]);
  if (claimed.length) {
    const reply = R.reminder[c.language]({});
    await addMessage(c, "agent", reply,"reminder");
    await audit(c.tenant, "agent", "reminder.sent", {}, c.awb, c.id);
    return { action: "reminded" as const, reply };
  }
  await q("UPDATE conversations SET status='escalated', outcome=$2, updated_at=now() WHERE id=$1", [c.id, JSON.stringify({ action: "no_reply", confirmed: true })]);
  await audit(c.tenant, "agent", "conversation.no_reply", {}, c.awb, c.id);
  return { action: "handed_to_ops" as const };
  });
}

export async function runReminders(tenant: string) {
  const due = await q<{ id: string }>(
    `SELECT c.id FROM conversations c WHERE c.tenant=$1 AND c.status='awaiting_customer' AND c.mode='agent' AND c.source<>'eval'
     AND COALESCE(c.reminder_sent_at,c.created_at) < now() - make_interval(mins => $2)
     AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.role='customer') LIMIT 100`,
    [tenant, env().REMINDER_AFTER_MINUTES],
  );
  for (const { id } of due) await sendReminder(id,false);
  const stale=await q<{id:string}>(`SELECT c.id FROM conversations c WHERE c.tenant=$1 AND c.source<>'eval' AND c.mode='agent'
   AND c.status IN ('awaiting_customer','awaiting_confirmation') AND c.updated_at < now()-make_interval(mins=>$2)
   AND EXISTS(SELECT 1 FROM messages m WHERE m.conversation_id=c.id AND m.role='customer') LIMIT 100`,[tenant,env().REMINDER_AFTER_MINUTES*2]);
  let escalated=0;
  for(const {id} of stale) await withConversationLock(id,async()=>{
    const c=await getConversation(id);
    if(!c || !["awaiting_customer","awaiting_confirmation"].includes(c.status) || c.mode !== "agent" || Date.now()-new Date(c.updated_at).getTime() < env().REMINDER_AFTER_MINUTES*120000) return;
    c.status="escalated";c.state={};c.outcome={action:"escalate",confirmed:true,reason:"unresolved conversation timeout"};
    await saveConversation(c);
    await audit(tenant,"agent","conversation.escalated",{why:"unresolved timeout"},c.awb,c.id);escalated++;
  });
  return { processed: due.length, escalated };
}

/** Resend writes whose result is unknown, with the same Idempotency-Key. */
export async function retryPending(tenant: string) {
  const rows = await q<{ dedupe_key: string; awb: string; kind: WriteKind; payload: object; conversation_id: string | null }>(
    `SELECT dedupe_key,awb,kind,payload,conversation_id FROM tms_actions WHERE tenant=$1 AND attempts<12
     AND (status='unknown' OR (status='pending' AND updated_at < now()-interval '90 seconds')) ORDER BY updated_at LIMIT 10`,
    [tenant],
  );
  let succeeded = 0;
  for (const r of rows) {
    const original = await getShipmentRow(tenant,r.awb);
    if (!original) continue;
    await withContactLock(tenant,original,async () => {
      const c = r.conversation_id ? await getConversation(r.conversation_id) : undefined;
      const ctx = c?.source==="eval" && c.api_key_enc ? makeEvalCtx(decrypt(c.api_key_enc)) : makeCtx(c?.api_key_enc ? decrypt(c.api_key_enc) : undefined);
      const ship = await getShipmentRow(tenant,r.awb);
      const parsed = validatePayload(r.kind,r.payload);
      if (!parsed.success || ctx.tenant !== tenant || !ship || actionKey(ctx,ship,r.kind,parsed.data) !== r.dedupe_key ||
          (r.kind !== "opt-out" && await isOptedOut(tenant,ship))) {
        await q("UPDATE tms_actions SET status='reconcile', error='Consent or attempt changed; verify original request manually' WHERE dedupe_key=$1 AND status IN ('unknown','pending')",[r.dedupe_key]);
        await audit(tenant,"retry","tms.reconcile_required",{kind:r.kind},r.awb,r.conversation_id ?? undefined);
        return;
      }
      const res = await performWrite(ctx,ship,r.kind,parsed.data,"retry",r.conversation_id ?? undefined);
      if (!res.ok) {
        if (res.code === "invalid" || res.code === "conflict") await q("UPDATE tms_actions SET status='reconcile',error=$2 WHERE dedupe_key=$1 AND status IN ('unknown','pending')",[r.dedupe_key,res.error]);
        return;
      }
      succeeded++;
      if (c && c.outcome && (c.status === "pending_tms" || (r.kind === "opt-out" && c.outcome.action === "opt_out"))) {
        await q("UPDATE conversations SET status=$3, outcome=$2, resolved_at=now() WHERE id=$1",[c.id,JSON.stringify({...c.outcome,confirmed:true}),r.kind === "opt-out" ? "closed" : "completed"]);
      }
    });
  }
  return { retried: rows.length, succeeded };
}
