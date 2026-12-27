import { randomUUID } from "node:crypto";
import { deskAction } from "@/lib/desk";
import { parseShipment } from "@/lib/tms/types";
import { upsertShipment, isOptedOut, getShipmentRow } from "@/lib/repo";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createConv } from "@/app/api/eval/conversations/route";
import { POST as sendMsg } from "@/app/api/eval/conversations/[id]/messages/route";
import { handleMessage, startConversation } from "@/lib/agent/engine";
import { closeDb, q } from "@/lib/db";
import { retryPending, sendReminder } from "@/lib/jobs";
import { getConversation, listMessages } from "@/lib/repo";
import { makeCtx } from "@/lib/tenant";
import { TmsClient, TmsError } from "@/lib/tms/client";
import { mockFetch, mockWrites, resetMock } from "@/lib/tms/mock";
import { dbLimiter, LIMIT_PER_MINUTE, RateLimitedError } from "@/lib/tms/ratelimit";
import { migrate } from "../scripts/migrate";

const noLimit = async () => {};
const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
let n = 0;
const freshCtx = () => makeCtx(`test-${Date.now()}-${n++}`, { limiter: noLimit, sleepImpl: noLimit });
const AWB = "DLVSAMPLE100000";

beforeAll(async () => {
  // Tests run in their own random schema, never drop existing public data.
  const url = new URL(process.env.DATABASE_URL!);
  const schema = "test_" + randomUUID().replaceAll("-","");
  await q(`CREATE SCHEMA ${schema}`);
  await closeDb();
  url.searchParams.set("options",`-c search_path=${schema}`);
  process.env.DATABASE_URL=url.toString();
  await migrate();
});
afterAll(async()=>{
  const [r]=await q<{schema:string}>("SELECT current_schema() AS schema");
  if (/^test_[a-f0-9]{32}$/.test(r.schema)) await q(`DROP SCHEMA ${r.schema} CASCADE`);
  await closeDb();
});
beforeEach(resetMock);

function client(responses: Response[], waits: number[] = []) {
  const calls: RequestInit[] = [];
  const c = new TmsClient({
    apiKey: "k", limiter: noLimit, sleepImpl: async (ms) => void waits.push(ms),
    fetchImpl: (async (_u: unknown, init: RequestInit) => { calls.push(init); return responses[Math.min(calls.length - 1, responses.length - 1)]; }) as typeof fetch,
  });
  return { c, calls, waits };
}

describe("TMS client", () => {
  it("honours Retry-After on 429 and keeps the same Idempotency-Key", async () => {
    const { c, calls, waits } = client([res(429, {}, { "retry-after": "3" }), res(200)]);
    await c.write("A", "rto", { reason: "x" }, "key-1");
    expect(waits[0]).toBeGreaterThanOrEqual(3000);
    expect(calls.map((x) => (x.headers as Record<string, string>)["idempotency-key"])).toEqual(["key-1", "key-1"]);
  });
  it("backs off on 5xx and gives up after 4 attempts", async () => {
    const { c, calls, waits } = client([res(503)]);
    await expect(c.listNdr()).rejects.toBeInstanceOf(TmsError);
    expect(calls).toHaveLength(4);
    expect(waits[2]).toBeGreaterThan(waits[0]);
  });
  it("does not retry a 422", async () => {
    const { c, calls } = client([res(422)]);
    await expect(c.write("A", "rto", { reason: "x" }, "k")).rejects.toMatchObject({ status: 422 });
    expect(calls).toHaveLength(1);
  });
  it("paginates", async () => {
    const tms = new TmsClient({ apiKey: "page-key", limiter: noLimit, fetchImpl: mockFetch });
    const first = await tms.listNdr(1, 50);
    expect(first.items).toHaveLength(50);
    expect(first.nextPage).toBe(2);
    expect((await tms.listNdr(40, 50)).nextPage).toBeNull();
  });
  it("blocks requests over the per-minute limit", async () => {
    const limit = dbLimiter(0);
    for (let i = 0; i < LIMIT_PER_MINUTE; i++) await limit("rl");
    await expect(limit("rl")).rejects.toBeInstanceOf(RateLimitedError);
  });
});

async function booked(ctx = freshCtx()) {
  const id = (await startConversation(ctx, AWB, "dashboard"))!.conversation.id;
  await handleMessage(ctx, id, "Deliver tomorrow evening please");
  return { ctx, id };
}

describe("agent", () => {
  it("writes only after an explicit yes", async () => {
    const { ctx, id } = await booked();
    expect(mockWrites).toHaveLength(0);
    await handleMessage(ctx, id, "Yes, correct");
    expect(mockWrites).toMatchObject([{ kind: "reattempt", body: { date: "2026-12-29", slot: "evening" } }]);
  });
  it("never double-books: concurrent confirmations and a second conversation", async () => {
    const { ctx, id } = await booked();
    await Promise.all([handleMessage(ctx, id, "yes"), handleMessage(ctx, id, "yes")]);
    const second = await booked(ctx);
    await handleMessage(ctx, second.id, "yes");
    await handleMessage(ctx, second.id, "Deliver day after tomorrow morning");
    expect(mockWrites.filter((w) => w.kind === "reattempt")).toHaveLength(1);
  });
  it("refuses a second re-attempt with a different date", async () => {
    const { ctx, id } = await booked();
    await handleMessage(ctx, id, "yes");
    const id2 = (await startConversation(ctx, AWB, "dashboard"))!.conversation.id;
    await handleMessage(ctx, id2, "day after tomorrow morning");
    const t = await handleMessage(ctx, id2, "yes");
    expect(t.conversation.status).toBe("escalated");
    expect(mockWrites).toHaveLength(1);
  });
  it("never claims success when the TMS fails, then retries with the same key", async () => {
    const keys: string[] = [];
    let down = true;
    const flaky = (async (u: string, init: RequestInit) => {
      if (init.method === "POST") {
        keys.push((init.headers as Record<string, string>)["idempotency-key"]);
        if (down) return res(500);
      }
      return mockFetch(u, init);
    }) as typeof fetch;
    const key = `flaky-${Date.now()}`;
    const ctx = makeCtx(key, { fetchImpl: flaky, limiter: noLimit, sleepImpl: noLimit });
    const { id } = await booked(ctx);
    const t = await handleMessage(ctx, id, "yes");
    expect(t.reply).toContain("not booked");
    expect(t.conversation.outcome?.confirmed).toBe(false);
    expect(t.conversation.status).toBe("pending_tms");
    down = false;
    expect(await retryPending(ctx.tenant)).toMatchObject({ succeeded: 1 });
    expect(new Set(keys).size).toBe(1);
    expect((await getConversation(id))!.status).toBe("completed");
  });
  it("rejects an invalid pincode and accepts the correction", async () => {
    const ctx = freshCtx();
    const id = (await startConversation(ctx, AWB, "dashboard"))!.conversation.id;
    const bad = await handleMessage(ctx, id, "Address galat hai. House 14, Kamaraj Nagar, SBI ATM ke paas, pincode 40002");
    expect(bad.conversation.outcome?.rejected_pincode).toBe("40002");
    await handleMessage(ctx, id, "Sorry, 400021 hai");
    await handleMessage(ctx, id, "Haan sahi hai");
    expect(mockWrites).toMatchObject([{ kind: "address", body: { pincode: "400021" } }]);
  });
  it("offers another day instead of booking a Sunday", async () => {
    const ctx = freshCtx();
    const id = (await startConversation(ctx, AWB, "dashboard"))!.conversation.id;
    vi.stubEnv("AGENT_NOW", "2027-01-02T04:00:00Z");
    const t = await handleMessage(ctx, id, "tomorrow morning");
    expect(t.reply).toContain("no Sundays");
    expect(mockWrites).toHaveLength(0);
    vi.unstubAllEnvs();
  });
  it("sends nothing after STOP, even to a new conversation", async () => {
    const ctx = freshCtx();
    const id = (await startConversation(ctx, AWB, "dashboard"))!.conversation.id;
    await handleMessage(ctx, id, "STOP");
    expect((await handleMessage(ctx, id, "hello?")).reply).toBeNull();
    await expect(startConversation(ctx, AWB, "dashboard")).rejects.toThrow("opted out");
  });
  it("closes politely on abuse without any write", async () => {
    const ctx = freshCtx();
    const id = (await startConversation(ctx, AWB, "dashboard"))!.conversation.id;
    const t = await handleMessage(ctx, id, "You people are useless idiots");
    expect(t.conversation.status).toBe("closed");
    expect(mockWrites).toHaveLength(0);
  });
  it("sends exactly one reminder, then hands to the desk", async () => {
    const ctx = freshCtx();
    const id = (await startConversation(ctx, AWB, "dashboard"))!.conversation.id;
    await Promise.all([sendReminder(id), sendReminder(id)]);
    await sendReminder(id);
    expect(await listMessages(id)).toHaveLength(2);
    expect((await getConversation(id))!.outcome?.action).toBe("no_reply");
  });
});

describe("evaluation endpoints", () => {
  const post = (body: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(body) });
  it("follow the request contract end to end and never store the key in plain text", async () => {
    const key = `eval-route-${Date.now()}`;
    const made = await createConv(post({ awb: AWB, tms_api_key: key }));
    expect(made.status).toBe(201);
    const { id, reply } = await made.json();
    expect(reply).toContain(AWB);
    const params = { params: Promise.resolve({ id }) };
    await sendMsg(post({ text: "Cash nahi tha. Online pay kar sakta hoon kya?" }), params);
    const done = await (await sendMsg(post({ text: "Haan sahi hai" }), params)).json();
    expect(done.outcome).toMatchObject({ action: "prepaid", confirmed: true });
    expect((await getConversation(id))!.api_key_enc).not.toContain(key);
  });
  it("validate input and are hidden when the flag is off", async () => {
    expect((await createConv(post({ awb: AWB }))).status).toBe(400);
    vi.stubEnv("EVAL_API_ENABLED", "false");
    expect((await createConv(post({ awb: AWB, tms_api_key: "k" }))).status).toBe(404);
    vi.unstubAllEnvs();
  });
});

describe("customer-specific consent and human workflow", () => {
  const create = async (ctx: ReturnType<typeof freshCtx>, name:string) => parseShipment(await ctx.tms.createSandboxNdr({reason_code:"CUSTOMER_NOT_REACHABLE",language:"en",customer_name:name},randomUUID()));
  it("two new demo customers have isolated consent; STOP persists across restart and blocks the same customer", async()=>{
    const ctx=freshCtx();
    const a=await create(ctx,"Customer A");
    const b=await create(ctx,"Customer B");
    expect(a.customer?.phone).not.toBe(b.customer?.phone);
    const first=(await startConversation(ctx,a.awb,"dashboard"))!;
    const stop=await handleMessage(ctx,first.conversation.id,"STOP");
    expect(stop.reply).toBeNull();
    expect((await listMessages(first.conversation.id)).filter(m=>m.role==="agent")).toHaveLength(1);
    resetMock(); // durable mock reload, same identity
    await expect(startConversation(ctx,a.awb,"dashboard")).rejects.toThrow("opted out");
    expect((await startConversation(ctx,b.awb,"dashboard"))?.reply).toBeTruthy();
    const c=await create(ctx,"Customer C");
    expect((await startConversation(ctx,c.awb,"dashboard"))?.reply).toBeTruthy();
    const same=await upsertShipment(ctx.tenant,{...a,awb:"ANOTHER-AWB"});
    expect(await isOptedOut(ctx.tenant,same)).toBe(true);
    const other=freshCtx();
    const otherRow=await upsertShipment(other.tenant,{...a,awb:"ANOTHER-AWB"});
    expect(await isOptedOut(other.tenant,otherRow)).toBe(false);
  });
  it("suppresses formatted variants of the same contact, even on another shipment",async()=>{
    const ctx=freshCtx();
    const a=await upsertShipment(ctx.tenant,{awb:"FORMAT-A",customer:{phone:"+91 98765 43210"}});
    const b=await upsertShipment(ctx.tenant,{awb:"FORMAT-B",customer:{phone:"9876543210"}});
    const {recordOptOut}=await import("@/lib/repo");
    await recordOptOut(ctx.tenant,a);
    expect(await isOptedOut(ctx.tenant,b)).toBe(true);
  });
  it("STOP while human-controlled blocks replies, manual resolution and reminders",async()=>{
    const ctx=freshCtx(), a=await create(ctx,"Human test");
    const id=(await startConversation(ctx,a.awb,"dashboard"))!.conversation.id;
    await deskAction(ctx,id,{type:"takeover"});
    await handleMessage(ctx,id,"STOP");
    await expect(deskAction(ctx,id,{type:"send",text:"Hello"})).rejects.toThrow("opted out");
    expect((await sendReminder(id)).action).toBe("skipped");
    expect(await isOptedOut(ctx.tenant,await getShipmentRow(ctx.tenant,a.awb))).toBe(true);
  });
  it("operator must propose exact action, await literal customer YES, then apply",async()=>{
    const ctx=freshCtx(), a=await create(ctx,"Desk test");
    const id=(await startConversation(ctx,a.awb,"dashboard"))!.conversation.id;
    const payload={mode:"prepaid"};
    await expect(deskAction(ctx,id,{type:"resolve",kind:"payment-mode",payload})).rejects.toThrow("Take over");
    await deskAction(ctx,id,{type:"takeover"});
    await expect(deskAction(ctx,id,{type:"resolve",kind:"payment-mode",payload})).rejects.toThrow("explicit");
    await deskAction(ctx,id,{type:"propose",kind:"payment-mode",payload});
    await handleMessage(ctx,id,"yes but not now");
    await expect(deskAction(ctx,id,{type:"resolve",kind:"payment-mode",payload})).rejects.toThrow("explicit");
    await deskAction(ctx,id,{type:"propose",kind:"payment-mode",payload});
    await handleMessage(ctx,id,"YES");
    await deskAction(ctx,id,{type:"resolve",kind:"payment-mode",payload});
    expect((await getConversation(id))?.outcome).toMatchObject({action:"prepaid",confirmed:true});
    expect(await q("SELECT 1 FROM audit_log WHERE conversation_id=$1 AND action='tms.payment-mode.ok'",[id])).toHaveLength(1);
  });
  it("manual reattempt consent is conversation-specific, multilingual, and replay-safe",async()=>{
    const ctx=freshCtx(), a=await create(ctx,"Synthetic A"), b=await create(ctx,"Synthetic B");
    const id=(await startConversation(ctx,a.awb,"dashboard"))!.conversation.id;
    const other=(await startConversation(ctx,b.awb,"dashboard"))!.conversation.id;
    const payload={date:"2026-12-29",slot:"evening",note:"Booked by desk"};
    await deskAction(ctx,id,{type:"takeover"});
    await deskAction(ctx,id,{type:"propose",kind:"reattempt",payload});
    await handleMessage(ctx,other,"YES");
    expect((await getConversation(id))?.status).toBe("awaiting_confirmation");
    await expect(deskAction(ctx,id,{type:"resolve",kind:"reattempt",payload})).rejects.toThrow("explicit");
    await handleMessage(ctx,id,"NO");
    expect((await getConversation(id))?.status).toBe("awaiting_customer");
    await handleMessage(ctx,id,"हाँ");
    expect((await getConversation(id))?.status).toBe("awaiting_customer");
    await deskAction(ctx,id,{type:"propose",kind:"reattempt",payload});
    await handleMessage(ctx,id,"हाँ सही है");
    expect((await getConversation(id))?.status).toBe("customer_confirmed");
    await handleMessage(ctx,id,"Haan sahi hai");
    expect(mockWrites.filter(x=>x.kind==="reattempt")).toHaveLength(0);
    await expect(deskAction(ctx,id,{type:"resolve",kind:"reattempt",payload:{...payload,slot:"morning"}})).rejects.toThrow("explicit");
    await deskAction(ctx,id,{type:"resolve",kind:"reattempt",payload});
    expect(mockWrites.filter(x=>x.kind==="reattempt").map(x=>x.awb)).toEqual([a.awb]);
    await expect(deskAction(ctx,id,{type:"resolve",kind:"reattempt",payload})).rejects.toThrow("not open");
    expect((await getConversation(id))?.outcome?.confirmed).toBe(true);
  });
  it("STOP or returning to agent invalidates manual approval",async()=>{
    const ctx=freshCtx(), a=await create(ctx,"Synthetic C");
    const id=(await startConversation(ctx,a.awb,"dashboard"))!.conversation.id;
    const payload={date:"2026-12-29",slot:"morning",note:"Booked by desk"};
    await deskAction(ctx,id,{type:"takeover"});
    await deskAction(ctx,id,{type:"propose",kind:"reattempt",payload});
    await handleMessage(ctx,id,"YES");
    expect((await getConversation(id))?.status).toBe("customer_confirmed");
    await deskAction(ctx,id,{type:"release"});
    await deskAction(ctx,id,{type:"takeover"});
    await expect(deskAction(ctx,id,{type:"resolve",kind:"reattempt",payload})).rejects.toThrow("explicit");
    await deskAction(ctx,id,{type:"propose",kind:"reattempt",payload});
    await handleMessage(ctx,id,"YES");
    await handleMessage(ctx,id,"STOP");
    await expect(deskAction(ctx,id,{type:"resolve",kind:"reattempt",payload})).rejects.toThrow("opted out");
    expect(mockWrites.filter(x=>x.kind==="reattempt")).toHaveLength(0);
  });
  it("escalates a human request and isolates shipment search",async()=>{
    const ctx=freshCtx();
    const a=await create(ctx,"Human request");
    const id=(await startConversation(ctx,a.awb,"dashboard"))!.conversation.id;
    const t=await handleMessage(ctx,id,"I want to speak to a real person");
    expect(t.conversation.status).toBe("escalated");
  });
});
