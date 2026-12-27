import { startConversation, OptedOutError } from "@/lib/agent/engine";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { handle, HttpError } from "@/lib/http";
import { upsertShipment } from "@/lib/repo";
import { makeCtx } from "@/lib/tenant";
export const maxDuration = 60;

/** ndr.created receiver. The body is only a hint: the shipment is re-read from the TMS. */
export const POST = handle(async (req) => {
  const secret = env().WEBHOOK_SECRET;
  if (!secret || !safeEqual(new URL(req.url).searchParams.get("secret") ?? "", secret)) throw new HttpError(401, "Unauthorized");
  const b = await req.json().catch(() => ({}));
  const awb = b?.awb ?? b?.data?.awb ?? b?.event?.awb;
  if (typeof awb !== "string" || awb.length > 64) throw new HttpError(400, "No awb in event");
  const ctx = makeCtx();
  await upsertShipment(ctx.tenant, await ctx.tms.getShipment(awb));
  try {
    await startConversation(ctx, awb, "outreach");
  } catch (e) {
    if (!(e instanceof OptedOutError)) throw e;
  }
  return { ok: true };
});
