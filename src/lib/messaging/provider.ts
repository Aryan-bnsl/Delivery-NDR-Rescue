import { validateRequest } from "twilio";
import { z } from "zod";
export type Channel="sms"|"whatsapp";
export type Send={channel:Channel;to:string;body:string;callback:string;contentSid?:string};
export type SendResult={sid:string;status:string};
export interface MessagingProvider {send(input:Send):Promise<SendResult>}
export class SendError extends Error{
  constructor(public disposition:"retry"|"rejected"|"uncertain", public code:string,public retryMs=0){super("Provider "+disposition);}
}
export function e164(raw:string):string|null {
  const s=raw.replace(/^whatsapp:/i,"").trim().replace(/[\s()-]/g,"");
  if(/^\+\d{8,15}$/.test(s)) return s;
  if(/^[6-9]\d{9}$/.test(s)) return "+91"+s;
  if(/^91[6-9]\d{9}$/.test(s)) return "+"+s;
  return null;
}
export function twilioAddress(channel:Channel,number:string){return channel==="whatsapp"?"whatsapp:"+number:number;}
const result=z.object({sid:z.string().regex(/^(SM|MM)[a-f0-9]{32}$/i),status:z.string().min(1).max(32)});
export class TwilioProvider implements MessagingProvider{
  constructor(private cfg:{accountSid:string;authToken:string;smsFrom:string;whatsappFrom:string},private fetcher:typeof fetch=fetch){}
  async send(input:Send):Promise<SendResult>{
    const from=input.channel==="sms"?this.cfg.smsFrom:this.cfg.whatsappFrom;
    const to=e164(input.to), sender=e164(from);
    if(!/^AC[a-f0-9]{32}$/i.test(this.cfg.accountSid)||!this.cfg.authToken||!to||!sender) throw new SendError("rejected","configuration");
    const data=new URLSearchParams({To:twilioAddress(input.channel,to),From:twilioAddress(input.channel,sender),StatusCallback:input.callback});
    if(input.contentSid) data.set("ContentSid",input.contentSid); else data.set("Body",input.body);
    let res:Response;
    try{res=await this.fetcher("https://api.twilio.com/2010-04-01/Accounts/"+this.cfg.accountSid+"/Messages.json",{
      method:"POST",headers:{authorization:"Basic "+Buffer.from(this.cfg.accountSid+":"+this.cfg.authToken).toString("base64"),"content-type":"application/x-www-form-urlencoded"},
      body:data,signal:AbortSignal.timeout(8000),redirect:"error",cache:"no-store"
    });}catch{throw new SendError("uncertain","network");}
    if(res.status===429) throw new SendError("retry","429",Math.min(3600000,Math.max(30000,Number(res.headers.get("retry-after")||0)*1000||30000)));
    // No documented idempotency key for Message creation. A 5xx or timeout may have created a message.
    if(res.status>=500) throw new SendError("uncertain",String(res.status));
    if(!res.ok) throw new SendError("rejected",String(res.status));
    let parsed;
    try{parsed=result.safeParse(await res.json());}catch{throw new SendError("uncertain","malformed-response");}
    if(!parsed.success) throw new SendError("uncertain","malformed-response");
    return parsed.data;
  }
}
export function validTwilioSignature(authToken:string,url:string,signature:string,form:URLSearchParams) {
  const params:Record<string,string|string[]> = Object.create(null);
  for(const [key,value] of form){const prev=params[key];params[key]=prev===undefined?value:Array.isArray(prev)?[...prev,value]:[prev,value];}
  try{return !!authToken && !!signature && validateRequest(authToken,signature,url,params);}catch{return false;}
}
