import { HttpError } from "../http";
import { messagingConfig,messagingCtx,sender } from "./config";
import { e164,validTwilioSignature,type Channel } from "./provider";
export async function verifyTwilio(req:Request,path:string){
  const cfg=messagingConfig();if(cfg.provider!=="twilio"||!cfg.accountSid||!cfg.authToken||!cfg.appUrl.startsWith("https://"))throw new HttpError(503,"Messaging webhook not configured");
  if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))throw new HttpError(415,"Expected form data");
  if(Number(req.headers.get("content-length")??0)>16000)throw new HttpError(413,"Request too large");
  const raw=await req.text();if(raw.length>16000)throw new HttpError(413,"Request too large");
  const f=new URLSearchParams(raw);const url=cfg.appUrl+path+new URL(req.url).search;
  if(!validTwilioSignature(cfg.authToken,url,req.headers.get("x-twilio-signature")??"",f)||f.get("AccountSid")!==cfg.accountSid)throw new HttpError(401,"Unauthorized");
  return {f,ctx:messagingCtx()};
}
export function verifiedChannel(f:URLSearchParams):Channel{
  const from=f.get("From")||"",to=f.get("To")||"";
  const channel=from.startsWith("whatsapp:")?"whatsapp":"sms";
  if(!e164(from)||e164(to)!==e164(sender(channel))||(channel==="whatsapp")!==to.startsWith("whatsapp:"))throw new HttpError(400,"Unrecognized sender/recipient");
  return channel;
}
