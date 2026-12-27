import { deskConsent } from "../desk-consent";
import { eligible, linkConversation, lastProposalSent } from "../messaging/links";
import type { Channel } from "../messaging/provider";
import { parseShipment } from "../tms/types";
import { q } from "../db";
import { env, now } from "../env";
import { encrypt } from "../crypto";
import { checkReattempt, istDate, dayOffset, validDates } from "../dates";
import { detectLanguage, toLang, type Lang } from "../language";
import { performWrite } from "../actions";
import {
  addMessage, audit, createConversation, getConversation, getShipmentRow, hasContactIdentity, isOptedOut, recordOptOut, saveConversation, upsertShipment,
  withConversationLock, withContactLock, type Conversation, type ShipmentRow,
} from "../repo";
import type { Ctx } from "../tenant";
import { parseMessage, type Parsed } from "./nlu";
import { learnedIntent } from "./learned";
import { llmClassify } from "./llm";
import { MISSING, R, REASONS, SLOT_NAMES } from "./replies";
import type { Action, Pending } from "./state";

export type Turn = { conversation: Conversation; reply: string | null };
export class OptedOutError extends Error {}

export async function startConversation(ctx: Ctx, awb: string, source: Conversation["source"], channel?:Channel) {
  // Always read current shipment status / remote consent. When the NDR feed has
  // already supplied customer identity, detail alone suffices (live detail omits it).
  const cached = await getShipmentRow(ctx.tenant,awb);
  const remote = cached?.phone ? parseShipment(await ctx.tms.getShipmentRaw(awb)) : await ctx.tms.getShipment(awb);
  const ship = await upsertShipment(ctx.tenant,remote);
  if (!ship) throw new Error("Unknown shipment");
  return withContactLock(ctx.tenant, ship, async () => {
  if (source==="outreach" && /rto|delivered|reattempt_scheduled/i.test(ship.tms_status??"")) return null;
  if (!hasContactIdentity(ship)) throw new Error("Customer contact unavailable; sync NDR feed first");
  if (await isOptedOut(ctx.tenant, ship)) throw new OptedOutError("Customer has opted out of messages");
  if(source==="live" && (!channel || !(await eligible(ctx.tenant,ship,channel)))) throw new Error("Live messaging requires verified recipient consent and enabled provider");
  const lang = toLang(ship.preferred_language);
  const conversation = await createConversation({ tenant: ctx.tenant, awb: ship.awb, attemptNo:ship.attempt_no, source, language: lang, apiKeyEnc: encrypt(ctx.apiKey), state: {} });
  if (!conversation) return null; // outreach already done for this shipment
  if(source==="live" && !(await linkConversation(conversation,ship,channel!))){
    await q("UPDATE conversations SET status='closed',resolved_at=now() WHERE id=$1",[conversation.id]); return null;
  }
  const reply = R.opening[lang]({
    name: ship.customer_name?.split(" ")[0] ?? "",
    brand: ship.brand ?? "",
    awb: ship.awb,
    reason: (REASONS[ship.reason_code ?? ""] ?? REASONS.CUSTOMER_NOT_REACHABLE)[lang],
  });
  await addMessage(conversation, "agent", reply,"opening");
  await audit(ctx.tenant, "agent", "conversation.started", { source }, ship.awb, conversation.id);
  return { conversation, reply };
  });
}

export function handleMessage(ctx: Ctx, id: string, text: string): Promise<Turn> {
  return withConversationLock(id, async () => {
    const c = await getConversation(id);
    if (!c || c.tenant !== ctx.tenant) throw new Error("Unknown conversation");
    const ship = await getShipmentRow(ctx.tenant, c.awb);
    await addMessage(c, "customer", text);
    const reply = await respond(ctx, c, ship, text.slice(0, 1000));
    await saveConversation(c);
    if (reply && !(await addMessage(c, "agent", reply))) return { conversation: c, reply: null };
    return { conversation: c, reply };
  });
}

function finish(c: Conversation, status: string) {
  c.status = status;
  c.state = {};
  c.resolved_at = status === "escalated" ? null : new Date();
}

async function escalate(ctx: Ctx, c: Conversation, why: string) {
  c.status = "escalated";
  c.state = {};
  c.outcome = c.outcome?.confirmed ? c.outcome : { action: "escalate", confirmed: true, reason: why };
  await audit(ctx.tenant, "agent", "conversation.escalated", { why }, c.awb, c.id);
  return R.escalate[c.language]({});
}

function note(c: Conversation, action: Action) {
  // informational turns must not erase an action that was really performed
  if (!c.outcome?.confirmed || ["no_promise", "redirect"].includes(c.outcome.action)) c.outcome = { action, confirmed: true };
}

async function respond(ctx: Ctx, c: Conversation, ship: ShipmentRow, text: string): Promise<string | null> {
  if (await isOptedOut(ctx.tenant, ship)) return null;
  c.language = detectLanguage(text, c.language);
  const pendingAddress = c.state.pending?.kind === "address";
  const p = parseMessage(text, now(), pendingAddress || ship.reason_code === "ADDRESS_ISSUE");
  await audit(ctx.tenant,"agent","intelligence.policy_decision",{
    source:"deterministic",intent:p.stop?"opt_out":p.human?"escalate":p.addressIntent?"address_update":p.prepaid?"prepaid":p.rto?"rto":p.date||p.slot?"reattempt":p.confirm?"confirmation":"unknown",
    explicitConfirmation:p.confirm === "yes",frustration:p.abuse,language:c.language
  },ship.awb,c.id);

  // STOP wins over everything, including human takeover.
  if (p.stop) return optOut(ctx, c, ship);
  if (c.mode === "human") {
    // Human takeover prevents automated writes. Record consent separately from TMS success.
    if (c.state.deskProposal && ["awaiting_confirmation","customer_confirmed"].includes(c.status)) {
      const consent = await deskConsent(c);
      if (consent?.confirmed && c.attempt_no === ship.attempt_no) {
        if (c.status !== "customer_confirmed") await audit(ctx.tenant,"desk","resolution.customer_confirmed",{kind:consent.kind},c.awb,c.id);
        c.status = "customer_confirmed";
      } else {
        c.state = {}; c.status = "awaiting_customer"; c.outcome = null;
        await audit(ctx.tenant,"desk",p.confirm === "no" ? "resolution.customer_rejected" : "resolution.consent_invalidated",{},c.awb,c.id);
      }
    }
    return null;
  }
  if(c.attempt_no!==ship.attempt_no) return escalate(ctx,c,"A newer delivery attempt exists; review the case");
  if (c.status === "closed" || c.status === "pending_tms") return null;

  const actionable = Boolean(p.date || p.address.line1 || p.prepaid || p.rto);
  if (p.abuse && !actionable) {
    c.outcome = c.outcome?.confirmed ? c.outcome : { action: "close_politely", confirmed: true };
    finish(c, "closed");
    return R.close[c.language]({});
  }
  if (p.human) return escalate(ctx, c, "customer asked for a person");
  if (p.paidClaim) return escalate(ctx, c, "customer says payment already made");
  if (p.discount) {
    note(c, "no_promise");
    c.state.pending = undefined;
    c.state.ready = false;
    return R.noPromise[c.language]({});
  }
  if (c.status === "completed" || c.status === "escalated") {
    if (!actionable && !p.addressIntent) return null; // e.g. "thanks": say nothing more
    return escalate(ctx, c, "change requested after the conversation was resolved");
  }

  const pending = c.state.pending;
  if (pending && c.state.ready && p.confirm === "yes" && !actionable && !p.addressIntent && !p.dateTooFar && !p.slot) return (await lastProposalSent(c)) ? execute(ctx, c, ship, pending) : null;

  if ([p.addressIntent, p.prepaid, Boolean(p.rto), Boolean(p.date || p.slot)].filter(Boolean).length > 1) {
    c.state = {}; c.status = "awaiting_customer"; c.outcome = null;
    return R.clarify[c.language]({});
  }
  const next = await interpret(ctx, c, ship, p, text);
  if (next !== undefined) return next;

  if (pending && p.confirm === "no") {
    c.state.pending = undefined;
    c.state.ready = false;
    return R.clarify[c.language]({});
  }
  c.state.ready = false; // ambiguity invalidates consent to the previous proposal
  c.state.unknown = (c.state.unknown ?? 0) + 1;
  if (c.state.unknown >= 3) return escalate(ctx, c, "could not understand the customer");
  return R.clarify[c.language]({});
}

/** Returns undefined when the message carries nothing we understand. */
async function interpret(ctx: Ctx, c: Conversation, ship: ShipmentRow, p: Parsed, text: string): Promise<string | null | undefined> {
  const pending = c.state.pending;
  if (p.addressIntent) return address(ctx, c, ship, p);
  if (p.prepaid) return propose(c, { kind: "prepaid" });
  if (p.rto) return propose(c, { kind: "rto", reason: p.rto === "never_ordered" ? "customer_never_ordered" : "customer_refused" });
  if (p.dateTooFar) return R.badDate[c.language]({ dates: validDates(now()).join(", ") });
  if (p.date || (p.slot && pending?.kind === "reattempt")) {
    const prev = pending?.kind === "reattempt" ? pending : undefined;
    return reattempt(c, p.date ?? prev?.date, p.slot ?? prev?.slot);
  }
  if (p.offTopic) {
    note(c, "redirect");
    return R.redirect[c.language]({});
  }
  if (p.slot) return reattempt(c, undefined, p.slot);
  if (p.confirm) return undefined;

  const llm = await llmClassify(text, [ship.customer_name ?? ""], fetch, {reason:ship.reason_code ?? undefined,language:c.language,pendingKind:c.state.pending?.kind,today:istDate(now()),pendingDate:pending?.kind==="reattempt"?pending.date:undefined,pendingSlot:pending?.kind==="reattempt"?pending.slot:undefined,ready:c.state.ready,unknown:c.state.unknown,synthetic:env().DEMO_MODE && c.source!=="live" && ship.phone?.startsWith("demo:")===true});
  if (!llm) {
    if(env().LLM_PROVIDER!=="none") await audit(ctx.tenant,"agent","intelligence.model_unavailable",{},ship.awb,c.id);
    const suggestion = learnedIntent(text);
    if (!suggestion) return undefined;
    await audit(ctx.tenant,"agent","intelligence.learned_decision",suggestion,ship.awb,c.id);
    // Learned action labels are only suggestions, not authorizations. For ambiguous stop,
    // no model-only opt-out write is attempted. A human can inspect the evidence.
    if(suggestion.score < 0.8) return undefined;
    if(suggestion.intent==="reattempt") return reattempt(c);
    if(suggestion.intent==="address_update") return address(ctx,c,ship,p);
    if(suggestion.intent==="prepaid") return propose(c,{kind:"prepaid"});
    if(suggestion.intent==="rto") return propose(c,{kind:"rto",reason:"customer_refused"});
    return undefined;
  }
  await audit(ctx.tenant,"agent","intelligence.model_decision",{intent:llm.intent,confidence:llm.confidence,sentiment:llm.sentiment,provider:llm.provider,model:llm.model,durationMs:llm.durationMs,ambiguous:llm.ambiguous,negated:llm.negated},ship.awb,c.id);
  if (llm.costInr) await q("UPDATE conversations SET llm_cost_inr=llm_cost_inr+$2 WHERE id=$1", [c.id, llm.costInr]);
  if ((llm.ambiguous || llm.negated) && llm.intent!=="opt_out") return undefined;
  if (llm.confidence < 0.75 && llm.intent !== "opt_out") return undefined;
  switch (llm.intent) {
    case "opt_out":
      await recordOptOut(ctx.tenant,ship);
      c.outcome={action:"opt_out",confirmed:false,reason:"Model indicated possible withdrawal; operator verification required"};
      finish(c,"closed");
      await audit(ctx.tenant,"agent","consent.review_required",{source:"llm"},ship.awb,c.id);
      await addMessage(c,"system","Possible opt-out: outbound communication suppressed. Verify TMS registration manually.");
      return null;
    case "wants_human": return escalate(ctx, c, "customer asked for a person");
    case "abuse": c.outcome = { action: "close_politely", confirmed: true }; finish(c, "closed"); return R.close[c.language]({});
    case "discount_request": note(c, "no_promise"); return R.noPromise[c.language]({});
    case "off_topic": note(c, "redirect"); return R.redirect[c.language]({});
    case "address_update": return address(ctx,c,ship,p);
    case "prepaid": return propose(c, { kind: "prepaid" });
    case "rto": return propose(c, { kind: "rto", reason: "customer_refused" });
    case "reattempt": return reattempt(c, llm.day_offset == null ? (pending?.kind==="reattempt"?pending.date:undefined) : istDate(now(), llm.day_offset), llm.slot ?? (pending?.kind==="reattempt"?pending.slot:undefined));
    default: return undefined; // an LLM "yes" never confirms a write
  }
}

async function optOut(ctx: Ctx, c: Conversation, ship: ShipmentRow) {
  if (await isOptedOut(ctx.tenant, ship)) return null;
  const res = await performWrite(ctx, ship, "opt-out", {}, "agent", c.id);
  c.outcome = { action: "opt_out", confirmed: res.ok };
  c.mode = "agent";
  finish(c, "closed");
  await addMessage(c, "system", "Customer opted out. Outbound communication stopped.");
  return null;
}

function propose(c: Conversation, pending: Pending) {
  c.state = { pending, ready: true };
  c.status = "awaiting_confirmation";
  c.outcome = describe(pending, false);
  const l = c.language;
  if (pending.kind === "prepaid") return R.confirmPrepaid[l]({});
  if (pending.kind === "rto") return R.confirmRto[l]({});
  if (pending.kind === "reattempt") return R.confirmReattempt[l]({ date: pending.date!, slot: SLOT_NAMES[l][pending.slot!] });
  const a = pending.address;
  return R.confirmAddress[l]({ address: [a.line1, a.landmark, a.city, a.pincode].filter(Boolean).join(", ") });
}

function describe(p: Pending, confirmed: boolean) {
  if (p.kind === "reattempt")
    return { action: "reattempt" as const, confirmed, date: p.date, day_offset: dayOffset(now(), p.date!), slot: p.slot };
  if (p.kind === "address") return { action: "address_update" as const, confirmed, ...p.address, rejected_pincode: p.rejected };
  if (p.kind === "rto") return { action: "rto" as const, confirmed, reason: p.reason };
  return { action: "prepaid" as const, confirmed };
}

function reattempt(c: Conversation, date?: string, slot?: "morning" | "afternoon" | "evening") {
  const l: Lang = c.language;
  const dates = validDates(now()).join(", ");
  if (date && checkReattempt(now(), date, slot)) {
    c.state = { pending: { kind: "reattempt", slot }, ready: false };
    c.status = "awaiting_customer";
    c.outcome = null;
    return R.badDate[l]({ dates });
  }
  if (date && slot) return propose(c, { kind: "reattempt", date, slot });
  c.state = { pending: { kind: "reattempt", date, slot }, ready: false };
  c.status = "awaiting_customer";
  return date ? R.askSlot[l]({}) : R.askDate[l]({ dates });
}

async function address(ctx: Ctx, c: Conversation, ship: ShipmentRow, p: Parsed) {
  const prev = c.state.pending?.kind === "address" ? c.state.pending : undefined;
  const a = { ...prev?.address, ...Object.fromEntries(Object.entries(p.address).filter(([, v]) => v)) };
  let rejected = prev?.rejected;
  const hold = (ready = false) => {
    c.state = { pending: { kind: "address", address: a, rejected }, ready };
    c.status = "awaiting_customer";
    c.outcome = { action: "address_update", confirmed: false, ...a, rejected_pincode: rejected };
  };

  if (a.pincode) {
    let service: { serviceable: boolean; city?: string } = { serviceable: false };
    if (/^[1-9]\d{5}$/.test(a.pincode)) {
      try {
        service = await ctx.tms.checkPincode(a.pincode);
      } catch {
        hold();
        return escalate(ctx, c, "pincode could not be checked");
      }
    }
    if (!service.serviceable) {
      const bad = a.pincode;
      rejected = bad;
      delete a.pincode;
      hold();
      return R.badPincode[c.language]({ pincode: bad });
    }
    a.city = service.city ?? ship.address?.city ?? "";
  }
  const missing = (["line1", "landmark", "pincode"] as const).filter((k) => !a[k]);
  if (missing.length) {
    hold();
    return R.askAddress[c.language]({ missing: missing.map((k) => MISSING[c.language][k]).join(", ") });
  }
  return propose(c, { kind: "address", address: a, rejected });
}

async function execute(ctx: Ctx, c: Conversation, ship: ShipmentRow, p: Pending) {
  const l = c.language;
  const [kind, payload, done] =
    p.kind === "reattempt" ? (["reattempt", { date: p.date!, slot: p.slot!, note: "Confirmed by customer on chat" }, R.doneReattempt[l]({ date: p.date!, slot: SLOT_NAMES[l][p.slot!] })] as const)
    : p.kind === "address" ? (["address", { line1: p.address.line1!, landmark: p.address.landmark!, city: p.address.city ?? "", pincode: p.address.pincode! }, R.doneAddress[l]({})] as const)
    : p.kind === "prepaid" ? (["payment-mode", { mode: "prepaid" }, R.donePrepaid[l]({})] as const)
    : (["rto", { reason: p.reason }, R.doneRto[l]({})] as const);

  const res = await performWrite(ctx, ship, kind, payload, "agent", c.id);
  if (res.ok) {
    c.outcome = describe(p, true);
    finish(c, "completed");
    return done;
  }
  c.outcome = describe(p, false);
  c.state = {};
  c.status = res.code === "unavailable" ? "pending_tms" : "escalated";
  if (res.code === "conflict") return R.alreadyBooked[l]({});
  return R.notConfirmed[l]({});
}
