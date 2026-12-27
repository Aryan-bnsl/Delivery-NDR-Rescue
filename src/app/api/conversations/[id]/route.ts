import { deskConsent } from "@/lib/desk-consent";
import { handle, HttpError } from "@/lib/http";
import { publicShipment } from "@/lib/queries";
import { getConversation, getShipmentRow, listMessages } from "@/lib/repo";
import { makeCtx } from "@/lib/tenant";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const c = await getConversation((await params).id);
  if (!c || c.tenant !== makeCtx().tenant) throw new HttpError(404, "Unknown conversation");
  return {
    conversation: { id: c.id, awb: c.awb, mode: c.mode, status: c.status, language: c.language, outcome: c.outcome, deskProposal: await deskConsent(c) },
    shipment: publicShipment(await getShipmentRow(c.tenant, c.awb)),
    messages: await listMessages(c.id),
  };
});
