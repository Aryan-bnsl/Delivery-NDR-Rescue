import { z } from "zod";
import { body,handle,HttpError } from "@/lib/http";
import { q } from "@/lib/db";
import { audit,contactHash,getShipmentRow,isOptedOut,withContactLock } from "@/lib/repo";
import { makeCtx } from "@/lib/tenant";
import { messagingCtx,messagingReady } from "@/lib/messaging/config";
import { e164 } from "@/lib/messaging/provider";
import { startConversation } from "@/lib/agent/engine";
import { dispatchOutbox,processInbox } from "@/lib/messaging/worker";
const schema=z.discriminatedUnion("type",[
  z.object({type:z.literal("consent"),awb:z.string().min(1).max(64),channel:z.enum(["sms","whatsapp"]),evidence:z.string().regex(/^[A-Za-z0-9_-]{4,80}$/),confirmed:z.literal(true)}).strict(),
  z.object({type:z.literal("start"),awb:z.string().min(1).max(64),channel:z.enum(["sms","whatsapp"])}).strict(),
  z.object({type:z.literal("process")}).strict()
]);
export const GET=handle(async()=>{
  const tenant=makeCtx().tenant;
  return {enabled:messagingReady(),outbox:await q("SELECT status,provider_status,count(*)::int AS count FROM message_outbox WHERE tenant=$1 GROUP BY status,provider_status",[tenant]),
    inbound:await q("SELECT status,count(*)::int AS count FROM message_inbox WHERE tenant=$1 GROUP BY status",[tenant])};
});
export const POST=handle(async req=>{
  const input=await body(req,schema),ctx=makeCtx();
  if(!messagingReady()||messagingCtx().tenant!==ctx.tenant)throw new HttpError(409,"Live messaging is disabled or not configured for this tenant");
  if(input.type==="process")return {inbound:await processInbox(ctx),outbound:await dispatchOutbox(ctx)};
  const ship=await getShipmentRow(ctx.tenant,input.awb);
  if(!ship||!ship.phone||!e164(ship.phone))throw new HttpError(404,"Eligible shipment not found");
  if(input.type==="consent")return withContactLock(ctx.tenant,ship,async()=>{
    if(await isOptedOut(ctx.tenant,ship))throw new HttpError(409,"STOP cannot be overridden");
    await q(`INSERT INTO messaging_consent(tenant,contact_hash,channel,evidence) VALUES($1,$2,$3,$4)
      ON CONFLICT(tenant,contact_hash,channel) DO NOTHING`,[ctx.tenant,contactHash(ctx.tenant,ship),input.channel,input.evidence]);
    await audit(ctx.tenant,"messaging","consent.recorded",{channel:input.channel},ship.awb);
    return {ok:true};
  });
  try{
    const result=await startConversation(ctx,input.awb,"live",input.channel);
    if(!result)throw new HttpError(409,"A live case already exists or this contact is active");
    return {id:result.conversation.id,queued:true};
  }catch(e){if(e instanceof HttpError)throw e;throw new HttpError(409,"Cannot start live conversation; check consent, opt-out and shipment status");}
});
