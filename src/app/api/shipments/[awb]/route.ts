import { parseShipment } from "@/lib/tms/types";
import { redact } from "@/lib/mask";
import { q } from "@/lib/db";
import { handle, HttpError } from "@/lib/http";
import { publicShipment } from "@/lib/queries";
import { getShipmentRow, isOptedOut, upsertShipment } from "@/lib/repo";
import { makeCtx } from "@/lib/tenant";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req, { params }: { params: Promise<{ awb: string }> }) => {
  const { awb } = await params;
  const ctx = makeCtx();
  let tmsTimeline: unknown[] = [];
  let tmsError: string | null = null;
  try {
    const raw = (await ctx.tms.getShipmentRaw(awb)) as Record<string, unknown>;
    const inner = (raw.shipment ?? raw.data ?? raw) as Record<string, unknown>;
    const t = inner.timeline ?? raw.timeline;
    if (Array.isArray(t)) tmsTimeline = t.map(item=>{
      const entry=(item??{}) as Record<string,unknown>;
      const at=typeof entry.at==="string" && Number.isFinite(Date.parse(entry.at))?new Date(entry.at).toISOString():null;
      return {at,event:typeof entry.event==="string"?redact(entry.event).slice(0,100):"TMS event"};
    });
    await upsertShipment(ctx.tenant, parseShipment(raw));
  } catch (e) {
    tmsError = (e as Error).name; // show cached data, and say that it is cached
  }
  const ship = await getShipmentRow(ctx.tenant, awb);
  if (!ship) throw new HttpError(404, "Unknown shipment");
  const [events, messages, conversations] = await Promise.all([
    q("SELECT id,actor,action,detail,created_at FROM audit_log WHERE tenant=$1 AND awb=$2 ORDER BY id", [ctx.tenant, awb]),
    q("SELECT m.id,m.role,m.text,m.created_at FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.tenant=$1 AND c.awb=$2 ORDER BY m.id", [ctx.tenant, awb]),
    q("SELECT id,status,source FROM conversations WHERE tenant=$1 AND awb=$2 ORDER BY created_at DESC", [ctx.tenant, awb]),
  ]);
  return { shipment: publicShipment(ship), consentBlocked:await isOptedOut(ctx.tenant,ship), events, messages, conversations, tmsTimeline, tmsError };
});
