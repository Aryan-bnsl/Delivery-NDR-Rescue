import { randomUUID } from "node:crypto";
import { beforeAll,afterAll,afterEach,describe,it,expect,vi } from "vitest";
import { migrate } from "../scripts/migrate";
import { q,closeDb } from "@/lib/db";
import { provisionUser,login,authenticate,issueReset,resetPassword,sessionCookie } from "@/lib/auth";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { GET as shipmentsRoute } from "@/app/api/shipments/route";
import { GET as conversationRoute } from "@/app/api/conversations/[id]/route";
import { POST as adminRoute } from "@/app/api/admin/route";
import { POST as privacyRoute } from "@/app/api/privacy/route";
import { POST as evalCreate } from "@/app/api/eval/conversations/route";
import { POST as evalMsg } from "@/app/api/eval/conversations/[id]/messages/route";
import { makeCtx } from "@/lib/tenant";
import { startConversation,handleMessage } from "@/lib/agent/engine";
import { addMessage,contactHash,createConversation,getConversation,getShipmentRow,isOptedOut,upsertShipment } from "@/lib/repo";
import { encrypt } from "@/lib/crypto";
import { TwilioProvider,validTwilioSignature,SendError } from "@/lib/messaging/provider";
import { receiveInbound,deliveryStatus } from "@/lib/messaging/worker";
import { getExpectedTwilioSignature } from "twilio";
import { anonymizeShipment } from "@/lib/privacy";
import { mockWrites,resetMock } from "@/lib/tms/mock";
import { llmClassify } from "@/lib/agent/llm";
import { reserveCloudLlmAttempt } from "@/lib/agent/budget";
import { POST as integrationCheck } from "@/app/api/cron/integration-check/route";
import { GET as cronTick } from "@/app/api/cron/tick/route";
const AWB="DLVSAMPLE100000";
const keyA="enterprise-test-a",keyB="enterprise-test-b";
const password="unit-test-password-only";
const origin="https://ndr.example.test";
const post=(path:string,input:unknown,cookie?:string,extras:Record<string,string>={})=>new Request(origin+path,{method:"POST",headers:{"content-type":"application/json",origin,...(cookie?{cookie}:{}),...extras},body:JSON.stringify(input)});
const cookie=(raw:string)=>sessionCookie(raw).split(";")[0];
let rawA:string,rawB:string,rawOps:string,idA:string;
beforeAll(async()=>{
 const url=new URL(process.env.DATABASE_URL!);const schema="test_"+randomUUID().replaceAll("-","");
 await q(`CREATE SCHEMA ${schema}`);await closeDb();url.searchParams.set("options",`-c search_path=${schema}`);process.env.DATABASE_URL=url.toString();await migrate();
 await provisionUser("a@example.test",password,"admin",keyA);
 await provisionUser("b@example.test",password,"admin",keyB);
 await provisionUser("ops@example.test",password,"operations",keyA);
 rawA=await login("a@example.test",password);rawB=await login("b@example.test",password);rawOps=await login("ops@example.test",password);
 idA=(await startConversation(makeCtx(keyA),AWB,"dashboard"))!.conversation.id;
});
afterAll(async()=>{const [r]=await q<{schema:string}>("SELECT current_schema() AS schema");if(/^test_[a-f0-9]{32}$/.test(r.schema))await q(`DROP SCHEMA ${r.schema} CASCADE`);await closeDb();});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("auth, RBAC and isolation",()=>{
 it("stores bcrypt and hashed session tokens, validates session",async()=>{
  const [u]=await q<{password_hash:string}>("SELECT password_hash FROM auth_users WHERE email='a@example.test'");
  expect(u.password_hash).toMatch(/^\$2[aby]\$12\$/);expect(u.password_hash).not.toContain(password);
  expect(await q("SELECT 1 FROM auth_sessions WHERE token_hash=$1",[rawA])).toHaveLength(0);
  expect((await authenticate(rawA))?.tenant).toBe(makeCtx(keyA).tenant);
 });
 it("authenticates login route and requires cookie",async()=>{
  vi.stubEnv("APP_URL",origin);
  const r=await loginRoute(post("/api/auth/login",{email:"a@example.test",password}));expect(r.status).toBe(200);expect(r.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Strict/);
  expect((await shipmentsRoute(new Request(origin+"/api/shipments"))).status).toBe(401);
 });
 it("isolates tenant reads and prevents cross-tenant conversation access",async()=>{
  expect((await conversationRoute(new Request(origin+"/api/conversations/"+idA,{headers:{cookie:cookie(rawB)}}),{params:Promise.resolve({id:idA})})).status).toBe(404);
  expect((await conversationRoute(new Request(origin+"/api/conversations/"+idA,{headers:{cookie:cookie(rawA)}}),{params:Promise.resolve({id:idA})})).status).toBe(200);
  const r=await shipmentsRoute(new Request(origin+"/api/shipments",{headers:{cookie:cookie(rawB)}}));expect((await r.json()).rows).toEqual([]);
 });
 it("rejects forged origins, operations admin access, and cross-tenant privacy deletion",async()=>{
  vi.stubEnv("APP_URL",origin);
  expect((await adminRoute(post("/api/admin",{type:"sync"},cookie(rawA),{origin:"https://evil.invalid"}))).status).toBe(403);
  expect((await adminRoute(post("/api/admin",{type:"sync"},cookie(rawOps)))).status).toBe(403);
  expect((await privacyRoute(post("/api/privacy",{type:"anonymize",awb:AWB,confirm:true},cookie(rawB)))).status).toBe(404);
 });
 it("single-use reset invalidates all existing sessions",async()=>{
  const code=await issueReset("ops@example.test");
  await resetPassword(code,"new-password-123");
  expect(await authenticate(rawOps)).toBeNull();
  await expect(resetPassword(code,"new-password-222")).rejects.toMatchObject({status:400});
  await expect(login("ops@example.test","new-password-123")).resolves.toBeTruthy();
 });
 it("rate limits login guesses",async()=>{
  for(let i=0;i<8;i++)await expect(login("nonexistent@example.test","incorrect-password")).rejects.toMatchObject({status:401});
  await expect(login("nonexistent@example.test","incorrect-password")).rejects.toMatchObject({status:429});
 },20000);
});
describe("real provider adapter protocol (no network)",()=>{
 const cfg={accountSid:"AC"+"a".repeat(32),authToken:"test-secret",smsFrom:"+15551230000",whatsappFrom:"+15551230000"};
 const sid="SM"+"b".repeat(32);
 it("uses Twilio authenticated REST form for SMS and WhatsApp templates",async()=>{
  const f=vi.fn(async()=>Response.json({sid,status:"queued"}));
  const p=new TwilioProvider(cfg,f as typeof fetch);
  await p.send({channel:"sms",to:"+919999999999",body:"synthetic",callback:origin+"/status"});
  await p.send({channel:"whatsapp",to:"+919999999999",body:"not sent",contentSid:"HX"+"c".repeat(32),callback:origin+"/status"});
  const calls=f.mock.calls as unknown as [string,RequestInit][];
  expect(calls[0][0]).toContain("/Messages.json");expect(String(calls[0][1].body)).toContain("Body=synthetic");
  const wa=new URLSearchParams(String(calls[1][1].body));expect(wa.get("To")).toBe("whatsapp:+919999999999");expect(wa.get("Body")).toBeNull();expect(wa.get("ContentSid")).toMatch(/^HX/);
 });
 it("validates exact signed URL and form, rejects tampering",()=>{
  const url=origin+"/webhook?outbox=abc",params={AccountSid:cfg.accountSid,MessageSid:sid,Body:"STOP"};
  const sig=getExpectedTwilioSignature(cfg.authToken,url,params);
  expect(validTwilioSignature(cfg.authToken,url,sig,new URLSearchParams(params))).toBe(true);
  expect(validTwilioSignature(cfg.authToken,url,sig,new URLSearchParams({...params,Body:"YES"}))).toBe(false);
  expect(validTwilioSignature(cfg.authToken,url+"x",sig,new URLSearchParams(params))).toBe(false);
 });
 it("retries only known rate rejection; ambiguous errors remain uncertain",async()=>{
  for(const [status,disposition] of [[429,"retry"],[500,"uncertain"],[400,"rejected"]] as const){
   const p=new TwilioProvider(cfg,(async()=>new Response("",{status})) as typeof fetch);
   await expect(p.send({channel:"sms",to:"+919999999999",body:"synthetic",callback:origin})).rejects.toMatchObject({disposition});
  }
  const p=new TwilioProvider(cfg,(async()=>{throw Error("timeout");}) as typeof fetch);
  await expect(p.send({channel:"sms",to:"+919999999999",body:"synthetic",callback:origin})).rejects.toBeInstanceOf(SendError);
 });
 it("deduplicates inbound STOP, suppresses queued replies and isolates customer consent",async()=>{
  const ctx=makeCtx("msg-test");
  const ship=await upsertShipment(ctx.tenant,{awb:"TEST-LIVE",customer:{name:"Synthetic",phone:"+919999999999",preferred_language:"en"}});
  const other=await upsertShipment(ctx.tenant,{awb:"TEST-OTHER",customer:{name:"Synthetic Two",phone:"+919999999998",preferred_language:"en"}});
  const c=await createConversation({tenant:ctx.tenant,awb:ship.awb,attemptNo:1,source:"live",language:"en",state:{},apiKeyEnc:encrypt(ctx.apiKey)});
  await q("INSERT INTO messaging_links(tenant,contact_hash,channel,conversation_id,recipient_enc) VALUES($1,$2,'sms',$3,$4)",[ctx.tenant,contactHash(ctx.tenant,ship),c.id,encrypt("+919999999999")]);
  await addMessage(c,"agent","Synthetic opening","opening");
  await receiveInbound(ctx,{sid,from:"+919999999999",channel:"sms",body:"STOP"});
  await receiveInbound(ctx,{sid,from:"+919999999999",channel:"sms",body:"STOP"});
  expect(await isOptedOut(ctx.tenant,ship)).toBe(true);expect(await isOptedOut(ctx.tenant,other)).toBe(false);
  expect(await q("SELECT 1 FROM message_inbox WHERE provider_sid=$1",[sid])).toHaveLength(1);
  expect((await q<{status:string}>("SELECT status FROM message_outbox WHERE conversation_id=$1",[c.id]))[0].status).toBe("suppressed");
  expect(await addMessage(c,"human","Do not send")).toBe(false);
 });
 it("status callbacks are monotonic and scoped to provider SID",async()=>{
  const ctx=makeCtx("msg-status");const c=(await startConversation(ctx,AWB,"dashboard"))!.conversation;
  const [m]=await q<{id:string}>("SELECT id FROM messages WHERE conversation_id=$1 LIMIT 1",[c.id]);const id=randomUUID();
  await q("INSERT INTO message_outbox(id,tenant,conversation_id,message_id,purpose,status) VALUES($1,$2,$3,$4,'opening','sending')",[id,ctx.tenant,c.id,m.id]);
  await deliveryStatus(ctx.tenant,id,sid,"delivered");await deliveryStatus(ctx.tenant,id,sid,"sent");await deliveryStatus(ctx.tenant,id,"SM"+"c".repeat(32),"read");
  expect((await q<{provider_status:string}>("SELECT provider_status FROM message_outbox WHERE id=$1",[id]))[0].provider_status).toBe("delivered");
  await deliveryStatus(ctx.tenant,id,sid,"read");expect((await q<{provider_status:string}>("SELECT provider_status FROM message_outbox WHERE id=$1",[id]))[0].provider_status).toBe("read");
 });
});
describe("retention and evaluation adapter",()=>{
 it("anonymizes terminal data without deleting opt-outs; re-sync does not resurrect PII",async()=>{
  const ctx=makeCtx("retention-test");const c=(await startConversation(ctx,AWB,"dashboard"))!.conversation;
  await handleMessage(ctx,c.id,"STOP");
  const before=await q("SELECT contact_hash FROM opt_outs WHERE tenant=$1",[ctx.tenant]);
  await anonymizeShipment(ctx.tenant,AWB);
  expect(await q("SELECT contact_hash FROM opt_outs WHERE tenant=$1",[ctx.tenant])).toEqual(before);
  const after=await getShipmentRow(ctx.tenant,AWB);expect(after.phone).toBeNull();expect(after.customer_name).toBeNull();
  await upsertShipment(ctx.tenant,await ctx.tms.getShipment(AWB));expect((await getShipmentRow(ctx.tenant,AWB)).phone).toBeNull();
  expect(await isOptedOut(ctx.tenant,after)).toBe(true);
 });
 it("protects active conversations from anonymization",async()=>{await expect(anonymizeShipment(makeCtx(keyA).tenant,AWB)).rejects.toMatchObject({status:409});});
 it("provisional API replay, wrong bearer, and malformed input",async()=>{
  resetMock();vi.stubEnv("EVAL_REQUIRE_KEY","true");const key="eval-prod-test";
  const h={"Idempotency-Key":"create-1"};
  const input={awb:AWB,tms_api_key:key};
  const a=await evalCreate(post("/api/eval/conversations",input,undefined,h));expect(a.status).toBe(201);
  const created=await a.json();expect(await (await evalCreate(post("/api/eval/conversations",input,undefined,h))).json()).toEqual(created);
  const path="/api/eval/conversations/"+created.id+"/messages",params={params:Promise.resolve({id:created.id})};
  expect((await evalMsg(post(path,{text:"yes"}),params)).status).toBe(401);
  const auth={authorization:"Bearer "+key};
  await evalMsg(post(path,{text:"Pay online please"},undefined,{...auth,"Idempotency-Key":"one"}),params);
  const x=await evalMsg(post(path,{text:"yes"},undefined,{...auth,"Idempotency-Key":"two"}),params);expect(x.status).toBe(200);
  const result=await x.json();expect(result.outcome).toMatchObject({action:"prepaid",confirmed:true});
  expect(await (await evalMsg(post(path,{text:"yes"},undefined,{...auth,"Idempotency-Key":"two"}),params)).json()).toEqual(result);
  expect(mockWrites.filter(x=>x.kind==="payment-mode")).toHaveLength(1);
  expect((await evalMsg(post(path,{text:"no"},undefined,{...auth,"Idempotency-Key":"two"}),params)).status).toBe(409);
  expect((await evalCreate(post("/api/eval/conversations",{...input,extra:true}))).status).toBe(400);
 });
});
describe("official India AI Open contract",()=>{
 it("returns exactly documented JSON, no extra auth header or prior history, writes TMS before replying",async()=>{
  vi.stubEnv("EVAL_CONTRACT","official-v1");vi.stubEnv("EVAL_REQUIRE_KEY","false");resetMock();
  const key="official-eval-"+randomUUID(),created=await evalCreate(post("/api/eval/conversations",{awb:AWB,tms_api_key:key}));
  expect(created.status).toBe(201); const result=await created.json();
  expect(Object.keys(result).sort()).toEqual(["conversation_id","messages"]);
  expect(result.messages).toEqual([{text:expect.any(String)}]);
  const id=result.conversation_id,path="/api/eval/conversations/"+id+"/messages",params={params:Promise.resolve({id})};
  const proposal=await (await evalMsg(post(path,{text:"Pay online please"}),params)).json();
  expect(Object.keys(proposal)).toEqual(["messages"]);expect(proposal.messages).toEqual([{text:expect.any(String)}]);expect(mockWrites).toHaveLength(0);
  const confirmed=await (await evalMsg(post(path,{text:"yes"}),params)).json();
  expect(Object.keys(confirmed)).toEqual(["messages"]);expect(confirmed.messages).toEqual([{text:expect.any(String)}]);
  expect(mockWrites).toMatchObject([{kind:"payment-mode"}]);
  expect((await getConversation(id))?.outcome).toMatchObject({action:"prepaid",confirmed:true});
  const stop=await (await evalMsg(post(path,{text:"STOP"}),params)).json();expect(stop).toEqual({messages:[]});
  expect(await (await evalMsg(post(path,{text:"hello"}),params)).json()).toEqual({messages:[]});
 });
 it("rejects malformed UUID and wrong source; empty turn returns only one reminder",async()=>{
  vi.stubEnv("EVAL_CONTRACT","official-v1");vi.stubEnv("EVAL_REQUIRE_KEY","false");
  const invalid=await evalMsg(post("/api/eval/conversations/invalid/messages",{text:"yes"}),{params:Promise.resolve({id:"-".repeat(36)})});expect(invalid.status).toBe(404);
  const made=await (await evalCreate(post("/api/eval/conversations",{awb:AWB,tms_api_key:"official-reminder-"+randomUUID()}))).json();
  const params={params:Promise.resolve({id:made.conversation_id})}, path="/api/eval/conversations/"+made.conversation_id+"/messages";
  expect(await (await evalMsg(post(path,{text:""}),params)).json()).toEqual({messages:[{text:expect.any(String)}]});
  expect(await (await evalMsg(post(path,{text:""}),params)).json()).toEqual({messages:[]});
 });
});
describe("structured LLM transport",()=>{
 const out={intent:"reattempt",confidence:0.92,sentiment:"neutral",day_offset:2,slot:"evening",ambiguous:false,negated:false};
 it("validates OpenAI schema output, retries 429 and includes only safe state",async()=>{
  vi.stubEnv("LLM_PROVIDER","openai");vi.stubEnv("LLM_MODEL","model-test");vi.stubEnv("LLM_API_KEY","test-key");vi.stubEnv("LLM_ALLOW_SYNTHETIC_TEXT","true");
  const f=vi.fn().mockResolvedValueOnce(new Response("",{status:429})).mockResolvedValueOnce(Response.json({choices:[{message:{content:JSON.stringify(out)}}],usage:{prompt_tokens:10,completion_tokens:6}}));
  const x=await llmClassify("parso shaam",[],f,{synthetic:true,pendingKind:"reattempt",language:"hinglish"});expect(x?.intent).toBe("reattempt");expect(x?.day_offset).toBe(2);
  expect(JSON.parse(f.mock.calls[0][1].body).response_format.type).toBe("json_schema");expect(f).toHaveBeenCalledTimes(2);
 });
 it("rejects non-synthetic cloud text and invalid or extra model fields",async()=>{
  vi.stubEnv("LLM_PROVIDER","openai");vi.stubEnv("LLM_MODEL","model-test");vi.stubEnv("LLM_API_KEY","test-key");vi.stubEnv("LLM_ALLOW_SYNTHETIC_TEXT","true");
  const f=vi.fn(async()=>Response.json({choices:[{message:{content:JSON.stringify({...out,execute:"rto"})}}]}));
  expect(await llmClassify("customer wants help",[],f as typeof fetch)).toBeNull();expect(f).not.toHaveBeenCalled();
  expect(await llmClassify("synthetic message",[],f as typeof fetch,{synthetic:true})).toBeNull();expect(f).toHaveBeenCalledTimes(2);
 });
});

describe("cloud inference budget and authenticated diagnostics",()=>{
 it("caps concurrent reservations and fails closed when disabled",async()=>{
  await q("DELETE FROM llm_usage_budget");
  vi.stubEnv("LLM_MAX_DAILY_REQUESTS","2");
  const accepted=await Promise.all([reserveCloudLlmAttempt(),reserveCloudLlmAttempt(),reserveCloudLlmAttempt(),reserveCloudLlmAttempt()]);
  expect(accepted.filter(Boolean)).toHaveLength(2);
  vi.stubEnv("LLM_MAX_DAILY_REQUESTS","0");expect(await reserveCloudLlmAttempt()).toBe(false);
  await q("DELETE FROM llm_usage_budget");
 });
 it("falls back on transport timeout and sends no requests over budget",async()=>{
  vi.stubEnv("LLM_PROVIDER","openai");vi.stubEnv("LLM_MODEL","gpt-6-luna");vi.stubEnv("LLM_API_KEY","test-key");vi.stubEnv("LLM_ALLOW_SYNTHETIC_TEXT","true");
  vi.stubEnv("LLM_MAX_DAILY_REQUESTS","1");
  const f=vi.fn(async()=>{throw new DOMException("timeout","TimeoutError");});
  expect(await llmClassify("Synthetic delivery request",[],f as typeof fetch,{synthetic:true})).toBeNull();
  expect(f).toHaveBeenCalledTimes(1);
  await q("DELETE FROM llm_usage_budget");
 });
 it("authenticates cron tests and validates only controlled read-only responses",async()=>{
  vi.stubEnv("CRON_SECRET","unit-test-cron-secret");vi.stubEnv("LLM_PROVIDER","openai");vi.stubEnv("LLM_MODEL","gpt-6-luna");vi.stubEnv("LLM_API_KEY","test-key");vi.stubEnv("LLM_ALLOW_SYNTHETIC_TEXT","true");
  vi.stubEnv("TWILIO_ACCOUNT_SID","AC"+"a".repeat(32));vi.stubEnv("TWILIO_AUTH_TOKEN","unit-test-token");vi.stubEnv("TWILIO_WHATSAPP_FROM","whatsapp:+14155550100");vi.stubEnv("MESSAGING_SEND_ENABLED","false");
  const input={intent:"reattempt",confidence:0.9,sentiment:"neutral",day_offset:1,slot:"afternoon",ambiguous:false,negated:false};
  const fake=vi.fn(async(u:string,init?:RequestInit)=>{
   if(u.includes("api.openai.com")){const b=JSON.parse(String(init?.body));expect(b.reasoning_effort).toBe("none");return Response.json({choices:[{message:{content:JSON.stringify(input)}}]});}
   expect(init?.method).toBe("GET");
   return Response.json({sid:"AC"+"a".repeat(32),status:"active"});
  });
  vi.stubGlobal("fetch",fake);
  const route=origin+"/api/cron/integration-check";
  expect((await integrationCheck(new Request(route,{method:"POST"}))).status).toBe(401);
  expect((await cronTick(new Request(origin+"/api/cron/tick"))).status).toBe(401);
  expect(fake).not.toHaveBeenCalled();
  const response=await integrationCheck(new Request(route,{method:"POST",headers:{authorization:"Bearer unit-test-cron-secret"}}));
  const data=await response.json();expect(data.llm.status).toBe("verified");expect(data.twilio.account).toBe("verified");expect(data.twilio.sendEnabled).toBe(false);expect(fake).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(data)).not.toContain("unit-test-token");
 });
 it("reports safe provider status without raw error bodies or malformed SID values",async()=>{
  vi.stubEnv("CRON_SECRET","unit-test-cron-secret");vi.stubEnv("LLM_PROVIDER","openai");vi.stubEnv("LLM_MODEL","gpt-6-luna");vi.stubEnv("LLM_API_KEY","test-key");vi.stubEnv("LLM_ALLOW_SYNTHETIC_TEXT","true");
  vi.stubEnv("TWILIO_ACCOUNT_SID","invalid-sensitive-value");vi.stubEnv("TWILIO_AUTH_TOKEN","unit-test-token");vi.stubEnv("TWILIO_WHATSAPP_FROM","whatsapp:+14155550100");
  const fake=vi.fn(async()=>Response.json({error:{message:"raw-provider-secret"}},{status:401}));
  vi.stubGlobal("fetch",fake);
  const response=await integrationCheck(new Request(origin+"/api/cron/integration-check",{method:"POST",headers:{authorization:"Bearer unit-test-cron-secret"}}));
  const data=await response.json();
  expect(data.llm).toMatchObject({status:"unverified",reason:"provider_http",httpStatus:401});
  expect(data.twilio).toMatchObject({account:"not_configured",accountSidFormat:"invalid",authTokenPresent:true});
  expect(fake).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(data)).not.toMatch(/raw-provider-secret|invalid-sensitive-value|unit-test-token/);
 });

});
