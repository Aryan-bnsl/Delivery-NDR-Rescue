/** Explicit opt-in. Only creates and changes fresh synthetic NDRs in an isolated sandbox tenant.
 * Requires real TMS_API_KEY, DEMO_MODE=false, dedicated DATABASE_URL, LIVE_VERIFY_CONFIRM=true.
 * Output contains no credentials or customer data. */
import { randomUUID } from "node:crypto";
import { env, now } from "../src/lib/env";
import { makeCtx } from "../src/lib/tenant";
import { migrate } from "./migrate";
import { closeDb, q } from "../src/lib/db";
import { startConversation, handleMessage } from "../src/lib/agent/engine";
import { parseShipment } from "../src/lib/tms/types";
import { upsertShipment } from "../src/lib/repo";
import { dbLimiter, sleep } from "../src/lib/tms/ratelimit";
import { validDates, dayOffset } from "../src/lib/dates";
import { strict as assert } from "node:assert";

async function main() {
  const e=env();
  if (e.DEMO_MODE || !e.TMS_API_KEY || process.env.LIVE_VERIFY_CONFIRM!=="true") throw new Error("Use a fresh sandbox tenant, DEMO_MODE=false, LIVE_VERIFY_CONFIRM=true");
  await migrate();
  const ctx=makeCtx(undefined,{limiter:async k=>{await dbLimiter(65000)(k);await sleep(2200)}});
  const page=await ctx.tms.listNdr(1,50);
  assert.equal(page.items.length,50); assert.equal(page.nextPage,2);
  console.log("PASS 50-item NDR page and pagination");
  const second=await ctx.tms.listNdr(2,50); assert.equal(second.items.length,50);
  assert(!second.items.some(s=>page.items.some(t=>s.awb===t.awb)));
  console.log("PASS distinct page 2");
  assert((await ctx.tms.checkPincode("110016")).serviceable);
  assert(!(await ctx.tms.checkPincode("999999")).serviceable);
  console.log("PASS valid/invalid pincode");
  const create=async (reason:string)=>{
    const s=parseShipment(await ctx.tms.createSandboxNdr({reason_code:reason,language:"en",customer_name:"Integration Test"},randomUUID()));
    await upsertShipment(ctx.tenant,s);
    const detail=await ctx.tms.getShipment(s.awb);
    assert(detail.customer?.phone);
    assert.equal(detail.awb,s.awb);
    return s;
  };
  const cases=[
    {reason:"FUTURE_DELIVERY_REQUESTED",message:`Deliver on ${validDates(now()).find(d=>dayOffset(now(),d)>0)} evening`,kind:"reattempt"},
    {reason:"ADDRESS_ISSUE",message:"New address: House 42, near Test Park, pincode 110016",kind:"address_update"},
    {reason:"COD_NOT_READY",message:"I want to pay online",kind:"prepaid"},
    {reason:"CUSTOMER_REFUSED",message:"Please cancel this parcel",kind:"rto"},
    {reason:"CUSTOMER_NOT_REACHABLE",message:"STOP",kind:"opt_out"},
  ];
  for (const test of cases.filter(c=>!process.env.LIVE_VERIFY_CASES || process.env.LIVE_VERIFY_CASES.split(",").includes(c.kind))) {
    try {
      const s=await create(test.reason);
      const started=(await startConversation(ctx,s.awb,"dashboard"))!;
      const proposal=await handleMessage(ctx,started.conversation.id,test.message);
      if(test.kind!=="opt_out") {
        assert.equal(proposal.conversation.outcome?.confirmed,false);
        assert.equal((await q("SELECT 1 FROM tms_actions WHERE tenant=$1 AND awb=$2",[ctx.tenant,s.awb])).length,0);
      }
      const turn=test.kind==="opt_out"?proposal:await handleMessage(ctx,started.conversation.id,"YES");
      assert.equal(turn.conversation.outcome?.action,test.kind);
      assert.equal(turn.conversation.outcome?.confirmed,true);
      const raw=await ctx.tms.getShipmentRaw(s.awb) as Record<string,unknown>;
      if(test.kind==="reattempt") assert(raw.next_attempt);
      if(test.kind==="address_update") assert.equal((raw.address as {pincode?:string}).pincode,"110016");
      if(test.kind==="prepaid") assert.match(String(raw.payment_mode).toLowerCase(),/^prepaid(_pending)?$/);
      if(test.kind==="rto") assert.match(String(raw.status),/rto|return/i);
      if(test.kind==="opt_out") { assert.equal(raw.opted_out,true); assert.equal(turn.reply,null); }
      const count=(await q("SELECT 1 FROM tms_actions WHERE tenant=$1 AND awb=$2 AND status='succeeded'",[ctx.tenant,s.awb])).length;
      await handleMessage(ctx,started.conversation.id,"YES");
      assert.equal((await q("SELECT 1 FROM tms_actions WHERE tenant=$1 AND awb=$2 AND status='succeeded'",[ctx.tenant,s.awb])).length,count);
      console.log("PASS "+test.kind+" confirmed through engine and verified by TMS readback");
    } catch(e) {
      console.log("FAIL "+test.kind+": "+(e instanceof Error ? e.name+": "+e.message.slice(0,160):"unknown"));
      process.exitCode=1;
    }
  }
}
main().catch(e=>{console.error("Live verification failed:",e.name,e.message.slice(0,160));process.exitCode=1}).finally(closeDb);
