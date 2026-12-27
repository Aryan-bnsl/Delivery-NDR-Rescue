import { handle } from "@/lib/http";
import { verifyTwilio } from "@/lib/messaging/webhook";
import { deliveryStatus } from "@/lib/messaging/worker";
export const POST=handle(async req=>{
  const {f,ctx}=await verifyTwilio(req,"/api/webhooks/twilio/status");
  await deliveryStatus(ctx.tenant,new URL(req.url).searchParams.get("outbox")||"",f.get("MessageSid")||"",f.get("MessageStatus")||"",f.get("ErrorCode")||undefined);
  return new Response(null,{status:204});
});
