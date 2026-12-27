import { q } from "./db";
import { sha256 } from "./crypto";
import { now } from "./env";
import { checkReattempt } from "./dates";
import { audit, recordOptOut, isOptedOut, type ShipmentRow } from "./repo";
import { TmsError, type WriteKind } from "./tms/client";
import { RateLimitedError } from "./tms/ratelimit";
import type { Ctx } from "./tenant";
import { z } from "zod";

const payloads = {
  reattempt: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slot: z.enum(["morning", "afternoon", "evening"]), note: z.string().max(200) }).strict(),
  address: z.object({ line1: z.string().min(3).max(200), landmark: z.string().min(2).max(100), city: z.string().min(2).max(60), pincode: z.string().regex(/^[1-9]\d{5}$/) }).strict(),
  "payment-mode": z.object({ mode: z.literal("prepaid") }).strict(),
  rto: z.object({ reason: z.string().min(2).max(100) }).strict(),
  "opt-out": z.object({}).strict(),
} as const;

export function validatePayload(kind: WriteKind, raw: unknown) { return payloads[kind].safeParse(raw); }

export type WriteResult =
  | { ok: true; duplicate: boolean }
  | { ok: false; code: "invalid" | "conflict" | "rejected" | "unavailable"; error: string };

const OUTCOME: Record<WriteKind, string> = { reattempt: "reattempt", address: "address_update", "payment-mode": "prepaid", rto: "rto", "opt-out": "opt_out" };

/**
 * The single guarded path to every TMS write (agent, desk staff and cron retries).
 * Order: validate -> reserve in the outbox -> call the TMS with a stable key.
 */
export function actionKey(ctx: Ctx, ship: ShipmentRow, kind: WriteKind, payload: object) {
  return `${ctx.tenant}:${ship.awb}:${ship.attempt_no}:${kind}${kind === "address" ? `:${sha256(JSON.stringify(payload)).slice(0, 12)}` : ""}`;
}

export async function performWrite(ctx: Ctx, ship: ShipmentRow, kind: WriteKind, raw: unknown, actor: string, conversationId?: string): Promise<WriteResult> {
  const parsed = payloads[kind].safeParse(raw);
  if (!parsed.success) return { ok: false, code: "invalid", error: parsed.error.issues.map((i) => i.path.join(".")).join(", ") };
  const payload = parsed.data as Record<string, string>;
  if (kind === "reattempt" && checkReattempt(now(), payload.date, payload.slot as "morning"))
    return { ok: false, code: "invalid", error: "date outside the allowed window" };

  if (kind !== "opt-out" && await isOptedOut(ctx.tenant, ship))
    return { ok: false, code: "conflict", error: "Customer opted out" };
  if (kind === "address") {
    try {
      if (!(await ctx.tms.checkPincode(payload.pincode)).serviceable)
        return { ok: false, code: "invalid", error: "Pincode is not serviceable" };
    } catch { return { ok: false, code: "unavailable", error: "Pincode verification unavailable" }; }
  }
  if (kind === "opt-out") await recordOptOut(ctx.tenant, ship); // honoured locally even if the TMS is down

  // A shipment can have only one of each change per delivery attempt, whatever conversation asks.
  const dedupe = actionKey(ctx,ship,kind,payload);
  const idem = sha256(`${dedupe}:${JSON.stringify(payload)}`).slice(0, 40);

  const inserted = await q(
    `INSERT INTO tms_actions (dedupe_key,idempotency_key,tenant,awb,kind,payload,status,conversation_id)
     VALUES ($1,$2,$3,$4,$5,$6,'pending',$7) ON CONFLICT (dedupe_key) DO NOTHING RETURNING 1`,
    [dedupe, idem, ctx.tenant, ship.awb, kind, JSON.stringify(payload), conversationId ?? null],
  );
  if (!inserted.length) {
    const [prev] = await q<{ idempotency_key: string; status: string; stale: boolean }>(
      "SELECT idempotency_key,status,updated_at < now()-interval '90 seconds' AS stale FROM tms_actions WHERE dedupe_key=$1",
      [dedupe],
    );
    const same = prev.idempotency_key === idem;
    if (prev.status === "succeeded")
      return same ? { ok: true, duplicate: true } : { ok: false, code: "conflict", error: "a change is already booked for this attempt" };
    // 'rejected' was definitively refused, so a corrected payload may replace it.
    // 'unknown'/'pending' may have reached the TMS, so only the identical request may be resent.
    if (prev.status !== "rejected" && !same) return { ok: false, code: "conflict", error: "an earlier request is still unconfirmed" };
    const claimed = await q(
      `UPDATE tms_actions SET status='pending', idempotency_key=$2, payload=$3, updated_at=now()
       WHERE dedupe_key=$1 AND (status IN ('rejected','unknown') OR (status='pending' AND updated_at < now()-interval '90 seconds')) RETURNING 1`,
      [dedupe, idem, JSON.stringify(payload)],
    );
    if (!claimed.length) return { ok: false, code: "unavailable", error: "request already in progress" };
  }

  try {
    await ctx.tms.write(ship.awb, kind, payload, idem);
  } catch (e) {
    const rejected = e instanceof TmsError && !e.retryable;
    const msg = e instanceof TmsError || e instanceof RateLimitedError ? e.message : "unexpected error";
    await q("UPDATE tms_actions SET status=$2, error=$3, attempts=attempts+1, updated_at=now() WHERE dedupe_key=$1", [dedupe, rejected ? "rejected" : "unknown", msg]);
    await audit(ctx.tenant, actor, `tms.${kind}.failed`, { error: msg }, ship.awb, conversationId);
    return { ok: false, code: rejected ? "rejected" : "unavailable", error: msg };
  }
  await markSucceeded(ctx.tenant, ship.awb, kind, dedupe);
  await audit(ctx.tenant, actor, `tms.${kind}.ok`, { payload }, ship.awb, conversationId);
  return { ok: true, duplicate: false };
}

async function markSucceeded(tenant: string, awb: string, kind: WriteKind, dedupe: string) {
  await q("UPDATE tms_actions SET status='succeeded', error=NULL, attempts=attempts+1, updated_at=now() WHERE dedupe_key=$1", [dedupe]);
  await q("UPDATE shipments SET recovery_outcome=$3, updated_at=now() WHERE tenant=$1 AND awb=$2", [tenant, awb, OUTCOME[kind]]);
}
