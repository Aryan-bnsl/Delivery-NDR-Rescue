import { randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import { body, handle, HttpError } from "@/lib/http";
import { retryPending, runOutreach, runReminders, syncNdr } from "@/lib/jobs";
import { audit, upsertShipment } from "@/lib/repo";
import { makeCtx } from "@/lib/tenant";
import { parseShipment } from "@/lib/tms/types";
export const maxDuration = 60;

const schema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("sync") }),
  z.object({ type: z.literal("outreach") }),
  z.object({ type: z.literal("jobs") }),
  z.object({ type: z.literal("webhook") }),
  z.object({
    type: z.literal("sandbox"),
    reason_code: z.enum(["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"]),
    language: z.enum(["en", "hi", "hinglish", "ta"]),
    customer_name: z.string().trim().min(2).max(60),
  }),
]);

export const POST = handle(async (req) => {
  const input = await body(req, schema);
  const ctx = makeCtx();
  if (input.type === "sync") return syncNdr(ctx, 5);
  if (input.type === "outreach") return runOutreach(ctx, 10);
  if (input.type === "jobs") return { reminders: await runReminders(ctx.tenant), retries: await retryPending(ctx.tenant) };
  if (input.type === "webhook") {
    const e = env();
    if (!e.APP_URL || !e.WEBHOOK_SECRET) throw new HttpError(422, "Set APP_URL and WEBHOOK_SECRET first");
    await ctx.tms.registerWebhook(`${e.APP_URL.replace(/\/$/, "")}/api/webhooks/tms?secret=${encodeURIComponent(e.WEBHOOK_SECRET)}`, randomUUID());
    await audit(ctx.tenant, "desk", "webhook.registered");
    return { ok: true };
  }
  const { reason_code, language, customer_name } = input;
  const raw = await ctx.tms.createSandboxNdr({ reason_code, language, customer_name }, randomUUID());
  let awb: string | null = null;
  try {
    const s = parseShipment(raw);
    await upsertShipment(ctx.tenant, s);
    awb = s.awb;
  } catch {
    await syncNdr(ctx, 1); // response had no shipment in it
  }
  await audit(ctx.tenant, "desk", "sandbox.ndr.created", {}, awb ?? undefined);
  return { awb };
});
