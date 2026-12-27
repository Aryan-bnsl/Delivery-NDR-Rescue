import { handle,HttpError } from "@/lib/http";
import { verifiedChannel,verifyTwilio } from "@/lib/messaging/webhook";
import { receiveInbound } from "@/lib/messaging/worker";
export const maxDuration=30;
export const POST=handle(async req=>{
  const {f,ctx}=await verifyTwilio(req,"/api/webhooks/twilio/inbound");
  const sid=f.get("MessageSid")||"",text=f.get("Body")||"";
  if(!/^(SM|MM)[a-f0-9]{32}$/i.test(sid))throw new HttpError(400,"Invalid MessageSid");
  // No automatic TwiML reply, including STOP. Queue genuine replies only after policy checks.
  await receiveInbound(ctx,{sid,from:f.get("From")||"",channel:verifiedChannel(f),body:f.get("OptOutType")==="STOP"?"STOP":text});
  return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>',{headers:{"Content-Type":"text/xml"}});
});
