import { q } from "../db";
import { decrypt, encrypt } from "../crypto";
import { audit, contactHash, getConversation, getShipmentRow, isOptedOut, recordOptOut, saveConversation, withContactLock } from "../repo";
import { handleMessage } from "../agent/engine";
import { isStop } from "../agent/nlu";
import { performWrite } from "../actions";
import { messagingConfig,messagingCtx,messagingReady,provider } from "./config";
import { e164, SendError, type Channel, type MessagingProvider } from "./provider";
import type { Ctx } from "../tenant";

export async function receiveInbound(ctx:Ctx,input:{sid:string;from:string;channel:Channel;body:string}){
  const phone=e164(input.from);if(!phone)return;
  const hash=contactHash(ctx.tenant,{awb:"",phone});
  const stop=isStop(input.body)||(input.channel==="sms"&&/^(stopall|end|quit|cancel|revoke|unsubscribe)$/i.test(input.body.trim()));
  const [link]=await q<{conversation_id:string}>(`SELECT conversation_id FROM messaging_links WHERE tenant=$1 AND contact_hash=$2 AND channel=$3`,[ctx.tenant,hash,input.channel]);
  const c=link?await getConversation(link.conversation_id):undefined;
  const ship=c?await getShipmentRow(ctx.tenant,c.awb):undefined;
  const process=async()=>{
    const inserted=await q(`INSERT INTO message_inbox(provider_sid,tenant,contact_hash,channel,conversation_id,body_enc,stop)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING 1`,[input.sid,ctx.tenant,hash,input.channel,c?.id??null,encrypt(input.body.slice(0,1000)),stop]);
    if(!inserted.length)return;
    if(stop){
      // Stop delivery immediately, even when no conversation can be mapped.
      await q("INSERT INTO opt_outs(tenant,contact_hash) VALUES($1,$2) ON CONFLICT DO NOTHING",[ctx.tenant,hash]);
      await q("UPDATE messaging_consent SET revoked_at=now() WHERE tenant=$1 AND contact_hash=$2",[ctx.tenant,hash]);
      if(ship) await recordOptOut(ctx.tenant,ship);
      await q(`UPDATE message_outbox SET status='suppressed',updated_at=now() WHERE tenant=$1 AND conversation_id IN
        (SELECT conversation_id FROM messaging_links WHERE tenant=$1 AND contact_hash=$2) AND status IN ('queued','retry')`,[ctx.tenant,hash]);
      await audit(ctx.tenant,"messaging","consent.withdrawn",{channel:input.channel},c?.awb,c?.id);
    }
    if(link)await q("UPDATE messaging_links SET last_inbound_at=now() WHERE conversation_id=$1",[link.conversation_id]);
    else await q("UPDATE message_inbox SET status='unmapped',body_enc=NULL WHERE provider_sid=$1",[input.sid]);
  };
  if(ship)await withContactLock(ctx.tenant,ship,process);else await process();
}
export async function processInbox(ctx:Ctx,limit=10){
  const rows=await q<{provider_sid:string;conversation_id:string;body_enc:string;stop:boolean}>(`SELECT provider_sid,conversation_id,body_enc,stop FROM message_inbox
    WHERE tenant=$1 AND status='queued' AND NOT EXISTS(SELECT 1 FROM message_inbox prior WHERE prior.conversation_id=message_inbox.conversation_id AND prior.created_at<message_inbox.created_at AND prior.status IN ('queued','processing','review')) ORDER BY created_at LIMIT $2`,[ctx.tenant,limit]);
  let processed=0;
  for(const row of rows){
    const claimed=await q("UPDATE message_inbox SET status='processing',updated_at=now() WHERE provider_sid=$1 AND status='queued' RETURNING 1",[row.provider_sid]);if(!claimed.length)continue;
    try{
      const c=await getConversation(row.conversation_id);if(!c||c.tenant!==ctx.tenant||c.source!=="live")throw Error();
      const ship=await getShipmentRow(ctx.tenant,c.awb);if(!ship)throw Error();
      if(row.stop)await withContactLock(ctx.tenant,ship,async()=>{
        const current=(await getConversation(c.id))!;
        const result=await performWrite(ctx,ship,"opt-out",{},"messaging",c.id);
        current.status="closed";current.state={};current.outcome={action:"opt_out",confirmed:result.ok};current.resolved_at=new Date();
        await saveConversation(current);
      });
      else if(!(await isOptedOut(ctx.tenant,ship))) await handleMessage(ctx,c.id,decrypt(row.body_enc));
      await q("UPDATE message_inbox SET status='processed',body_enc=NULL,updated_at=now() WHERE provider_sid=$1",[row.provider_sid]);processed++;
    }catch{
      // No blind replay of a possibly already-applied turn or TMS confirmation.
      await q("UPDATE message_inbox SET status='review',updated_at=now() WHERE provider_sid=$1",[row.provider_sid]);
      await audit(ctx.tenant,"messaging","inbound.review_required",{},undefined,row.conversation_id);
    }
  }
  await q("UPDATE message_inbox SET status='review',updated_at=now() WHERE tenant=$1 AND status='processing' AND updated_at<now()-interval '5 minutes'",[ctx.tenant]);
  return {processed};
}
type Out={id:string;conversation_id:string;message_id:string;purpose:string;attempts:number};
export async function dispatchOutbox(ctx:Ctx,adapter:MessagingProvider=provider(),limit=10){
  if(!messagingReady() || messagingCtx().tenant!==ctx.tenant)return {sent:0,disabled:true};
  const cfg=messagingConfig();
  await q("UPDATE message_outbox SET status='uncertain',updated_at=now(),error_code='worker-interrupted' WHERE tenant=$1 AND status='sending' AND updated_at<now()-interval '2 minutes'",[ctx.tenant]);
  const rows=await q<Out>(`SELECT id,conversation_id,message_id,purpose,attempts FROM message_outbox o WHERE tenant=$1 AND status IN ('queued','retry') AND next_attempt_at<=now()
    AND NOT EXISTS(SELECT 1 FROM message_outbox prior WHERE prior.conversation_id=o.conversation_id AND prior.message_id<o.message_id AND prior.status IN ('queued','retry','sending','uncertain'))
    ORDER BY message_id LIMIT $2`,[ctx.tenant,limit]);
  let sent=0;
  for(const row of rows){
    const c=await getConversation(row.conversation_id);if(!c||c.tenant!==ctx.tenant)continue;
    const ship=await getShipmentRow(ctx.tenant,c.awb);if(!ship)continue;
    await withContactLock(ctx.tenant,ship,async()=>{
      const [claimed]=await q("UPDATE message_outbox SET status='sending',attempts=attempts+1,updated_at=now() WHERE id=$1 AND status IN ('queued','retry') RETURNING 1",[row.id]);if(!claimed)return;
      const current=await getConversation(c.id);
      const [link]=await q<{recipient_enc:string;channel:Channel;last_inbound_at:Date|null;contact_hash:string}>(`SELECT l.* FROM messaging_links l JOIN messaging_consent p ON p.tenant=l.tenant AND p.contact_hash=l.contact_hash AND p.channel=l.channel AND p.revoked_at IS NULL
        WHERE l.tenant=$1 AND l.conversation_id=$2`,[ctx.tenant,c.id]);
      const [m]=await q<{text:string;role:string}>("SELECT text,role FROM messages WHERE id=$1",[row.message_id]);
      const fresh=await getShipmentRow(ctx.tenant,c.awb);
      if(!current||!link||!fresh||!m||await isOptedOut(ctx.tenant,fresh)||contactHash(ctx.tenant,fresh)!==link.contact_hash||current.status==="closed"|| (m.role==="agent"&&current.mode==="human")||current.attempt_no!==fresh.attempt_no){
        await q("UPDATE message_outbox SET status='suppressed',updated_at=now() WHERE id=$1",[row.id]);return;
      }
      let contentSid:string|undefined;
      if(link.channel==="whatsapp"&&(!link.last_inbound_at||Date.now()-new Date(link.last_inbound_at).getTime()>=24*3600000)){
        contentSid=row.purpose==="opening"?cfg.waOpening:row.purpose==="reminder"?cfg.waReminder:undefined;
        if(!contentSid||!/^HX[a-f0-9]{32}$/i.test(contentSid)){
          await q("UPDATE message_outbox SET status='failed',error_code='template-required',updated_at=now() WHERE id=$1",[row.id]);
          await q("UPDATE conversations SET status='escalated',state='{}' WHERE id=$1 AND status NOT IN ('closed','completed')",[c.id]);return;
        }
      }
      try{
        const r=await adapter.send({channel:link.channel,to:decrypt(link.recipient_enc),body:m.text,contentSid,callback:cfg.appUrl+"/api/webhooks/twilio/status?outbox="+row.id});
        await q(`UPDATE message_outbox SET provider_sid=COALESCE(provider_sid,$2),provider_status=COALESCE(provider_status,$3),
          status=CASE WHEN status='sending' THEN 'accepted' ELSE status END,updated_at=now() WHERE id=$1 AND (provider_sid IS NULL OR provider_sid=$2)`,[row.id,r.sid,r.status]);sent++;
        await audit(ctx.tenant,"messaging","outbound.accepted",{channel:link.channel},c.awb,c.id);
      }catch(e){
        const err=e instanceof SendError?e:new SendError("uncertain","unexpected");
        const next=err.disposition==="retry"&&row.attempts<4?"retry":err.disposition==="uncertain"?"uncertain":"failed";
        await q("UPDATE message_outbox SET status=$2,error_code=$3,next_attempt_at=now()+make_interval(secs=>$4),updated_at=now() WHERE id=$1 AND status='sending'",[row.id,next,err.code,Math.ceil(err.retryMs/1000)]);
        await audit(ctx.tenant,"messaging","outbound."+next,{code:err.code},c.awb,c.id);
      }
    });
  }
  return {sent,disabled:false};
}
const order:Record<string,number>={accepted:0,queued:1,sending:2,sent:3,delivered:4,read:5,failed:4,undelivered:4,canceled:4};
export async function deliveryStatus(tenant:string,id:string,sid:string,status:string,error?:string){
  if(!(status in order)||!/^(SM|MM)[a-f0-9]{32}$/i.test(sid)||!/^[0-9a-f-]{36}$/i.test(id))return;
  const [row]=await q<{provider_status:string|null;provider_sid:string|null;status:string}>( "SELECT provider_status,provider_sid,status FROM message_outbox WHERE tenant=$1 AND id=$2",[tenant,id]);
  if(!row|| (row.provider_sid&&row.provider_sid!==sid)||!["sending","accepted","uncertain","failed"].includes(row.status))return;
  if(row.provider_status && (order[status]<(order[row.provider_status]??0)||["read","delivered","failed","undelivered","canceled"].includes(row.provider_status)&&!(row.provider_status==="delivered"&&status==="read")))return;
  await q("UPDATE message_outbox SET provider_sid=$3,provider_status=$4,status=$5,error_code=$6,updated_at=now() WHERE tenant=$1 AND id=$2 AND (provider_sid IS NULL OR provider_sid=$3) AND provider_status IS NOT DISTINCT FROM $7",[tenant,id,sid,status,["failed","undelivered","canceled"].includes(status)?"failed":"accepted",error?.match(/^\d{1,8}$/)?.[0]??null,row.provider_status]);
}
