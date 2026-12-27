import { lastProposalSent } from "./messaging/links";
import { z } from "zod";
import { performWrite, validatePayload } from "./actions";
import { isYes } from "./agent/nlu";
import { checkReattempt } from "./dates";
import { now } from "./env";
import { listMessages } from "./repo";
import { HttpError } from "./http";
import { sendReminder } from "./jobs";
import {
  addMessage, audit, getConversation, getShipmentRow, isOptedOut, saveConversation, withConversationLock,
} from "./repo";
import type { Ctx } from "./tenant";
import type { Action, Outcome } from "./agent/state";

export const deskSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("takeover") }),
  z.object({ type: z.literal("release") }),
  z.object({ type: z.literal("remind") }),
  z.object({ type: z.literal("close") }),
  z.object({ type: z.literal("send"), text: z.string().trim().min(1).max(1000) }),
  z.object({ type: z.literal("propose"), kind: z.enum(["reattempt", "address", "payment-mode", "rto"]), payload: z.record(z.string(), z.string()) }),
  z.object({ type: z.literal("resolve"), kind: z.enum(["reattempt", "address", "payment-mode", "rto"]), payload: z.record(z.string(), z.string()) }),
]);

const ACTION: Record<string, Action> = { reattempt: "reattempt", address: "address_update", "payment-mode": "prepaid", rto: "rto" };
const PROMISE = /\b(discount|refund|cash ?back|free delivery|coupon)\b|छूट|रिफंड|தள்ளுபடி/i;

export async function deskAction(ctx: Ctx, id: string, a: z.infer<typeof deskSchema>) {
  const found = await getConversation(id);
  if (!found || found.tenant !== ctx.tenant) throw new HttpError(404, "Unknown conversation");
  if (a.type === "remind") return sendReminder(id);
  return withConversationLock(id, async () => {
    const c = (await getConversation(id))!;
    const ship = await getShipmentRow(ctx.tenant, c.awb);
    if (a.type === "takeover") c.mode = "human";
    if (a.type === "release") { c.mode = "agent"; if (c.status === "escalated") c.status = "awaiting_customer"; c.state = {}; }
    if (a.type === "close") { c.status = "closed"; c.state = {}; c.resolved_at = new Date(); }
    if (a.type === "send") {
      if (await isOptedOut(ctx.tenant, ship)) throw new HttpError(409, "Customer opted out. No messages can be sent.");
      if (c.mode !== "human") throw new HttpError(409, "Take over the conversation first");
      if (c.status === "closed") throw new HttpError(409,"Conversation closed");
      c.state = {}; // free-form operator messages invalidate a previous exact proposal
      if (PROMISE.test(a.text)) throw new HttpError(422, "Messages may not mention discounts, refunds or free delivery");
      await addMessage(c, "human", a.text);
    }
    if (a.type === "propose" || a.type === "resolve") {
      if (c.mode !== "human") throw new HttpError(409,"Take over first");
      if(c.attempt_no!==ship.attempt_no) throw new HttpError(409,"A newer delivery attempt exists");
      if (await isOptedOut(ctx.tenant,ship)) throw new HttpError(409,"Customer opted out");
      if (["closed","completed","pending_tms"].includes(c.status)) throw new HttpError(409,"Conversation is not open for changes");
      const parsed = validatePayload(a.kind,a.payload);
      if (!parsed.success) throw new HttpError(422,"Invalid resolution fields");
      const payload = parsed.data as Record<string,string>;
      if (a.kind === "reattempt" && checkReattempt(now(),payload.date,payload.slot as "morning")) throw new HttpError(422,"Invalid date or slot");
      if (a.type === "resolve") {
        const proposal = c.state.deskProposal;
        const messages = await listMessages(c.id);
        const subsequent = proposal ? messages.slice(messages.findIndex(m => m.id === proposal.messageId)+1) : [];
        const latest = subsequent.at(-1);
        const same = proposal && proposal.kind === a.kind && Object.keys(payload).every(k=>proposal.payload[k] === payload[k]) && Object.keys(payload).length===Object.keys(proposal.payload).length;
        if (!(await lastProposalSent(c)) || !same || !latest || latest.role !== "customer" || !isYes(latest.text) || subsequent.length !== 1)
          throw new HttpError(409,"Send exact proposal and wait for an explicit customer yes");
      }
      if (a.kind === "address") {
        const ok = /^[1-9]\d{5}$/.test(a.payload.pincode ?? "") && (await ctx.tms.checkPincode(a.payload.pincode)).serviceable;
        if (!ok) throw new HttpError(422, "Pincode is not serviceable");
      }
      if (a.type === "propose") {
        const summary = a.kind === "reattempt" ? `Reattempt on ${payload.date}, ${payload.slot}` :
          a.kind === "address" ? `Change address to ${payload.line1}, ${payload.landmark}, ${payload.city}, ${payload.pincode}` :
          a.kind === "payment-mode" ? "Switch to prepaid online payment" : "Return parcel to seller";
        await addMessage(c,"human",`${summary}. Please reply YES to confirm or NO to reject.`);
        const last = (await listMessages(c.id)).at(-1)!;
        c.state = {deskProposal:{kind:a.kind,payload,messageId:last.id}};
        c.status = "awaiting_confirmation";
        c.outcome = {action:ACTION[a.kind],confirmed:false};
        await saveConversation(c);
        await audit(ctx.tenant,"desk","resolution.proposed",{kind:a.kind},c.awb,c.id);
        return {ok:true};
      }
      const res = await performWrite(ctx, ship, a.kind, payload, "desk", c.id);
      if (!res.ok) {
        c.status = res.code === "unavailable" ? "pending_tms" : "escalated";
        c.outcome = {action:ACTION[a.kind],confirmed:false};
        c.state = {};
        await saveConversation(c);
        throw new HttpError(res.code === "invalid" ? 422 : res.code === "conflict" ? 409 : 502, res.error);
      }
      c.status = "completed";
      c.state = {};
      c.resolved_at = new Date();
      c.outcome = { action: ACTION[a.kind], confirmed: true, ...a.payload } as Outcome;
      await addMessage(c, "system", `Desk resolved: ${a.kind}`);
    }
    await saveConversation(c);
    if (a.type !== "send" && a.type !== "resolve") await audit(ctx.tenant, "desk", `conversation.${a.type}`, {}, c.awb, c.id);
    if (a.type === "send") await audit(ctx.tenant, "desk", "message.sent", {}, c.awb, c.id);
    return { ok: true };
  });
}
