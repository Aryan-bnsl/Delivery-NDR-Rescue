import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { handle, HttpError } from "@/lib/http";
import { llmClassify } from "@/lib/agent/llm";
import { reserveCloudLlmAttempt } from "@/lib/agent/budget";
import { messagingConfig } from "@/lib/messaging/config";
import { e164 } from "@/lib/messaging/provider";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** Manual, authenticated and write-free provider test. Never accepts customer text or a recipient. */
export const POST=handle(async(req)=>{
  const e=env();
  if(!e.CRON_SECRET||!safeEqual(req.headers.get("authorization")??"",`Bearer ${e.CRON_SECRET}`))throw new HttpError(401,"Unauthorized");
  const config=messagingConfig();
  const senderFormat=e164(config.whatsappFrom)?"valid":"invalid";
  const llmCheck=async()=>{
    if(e.LLM_PROVIDER==="none"||!e.LLM_MODEL||!e.LLM_API_KEY||!e.DEMO_MODE||!e.LLM_ALLOW_SYNTHETIC_TEXT)return {status:"not_configured"};
    let failure:{reason:string;httpStatus?:number}={reason:"unknown"};
    const result=await llmClassify("I can receive the parcel tomorrow afternoon.",[],fetch,{synthetic:true,language:"en",reason:"CUSTOMER_NOT_REACHABLE"},reserveCloudLlmAttempt,code=>{failure=code;});
    return result?{status:"verified",intent:result.intent,model:result.model,latencyMs:result.durationMs}:{status:"unverified",...failure};
  };
  const twilioCheck=async()=>{
    const accountSidFormat=/^AC[a-f0-9]{32}$/i.test(config.accountSid)?"valid":config.accountSid?"invalid":"missing";
    const authTokenPresent=!!config.authToken;
    if(accountSidFormat!=="valid"||!authTokenPresent)return {account:"not_configured",accountSidFormat,authTokenPresent,senderFormat,sendEnabled:config.enabled};
    try {
      const res=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}.json`,{
        method:"GET",headers:{authorization:"Basic "+Buffer.from(config.accountSid+":"+config.authToken).toString("base64")},
        signal:AbortSignal.timeout(8000),redirect:"error",cache:"no-store"});
      if(!res.ok)return {account:"unverified",httpStatus:res.status,senderFormat,sendEnabled:config.enabled};
      const data=await res.json();
      return {account:data.sid===config.accountSid&&data.status==="active"?"verified":"unverified",senderFormat,sendEnabled:config.enabled};
    } catch {return {account:"unverified",senderFormat,sendEnabled:config.enabled};}
  };
  const [llm,twilio]=await Promise.all([llmCheck(),twilioCheck()]);
  return {llm,twilio};
});
