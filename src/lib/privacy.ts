import { q,withDbClient } from "./db";
import { audit,contactHash,getShipmentRow,withContactLock } from "./repo";
import { HttpError } from "./http";

/** Explicit erasure only; do not destroy unresolved writes or opt-outs. */
export async function anonymizeShipment(tenant:string,awb:string) {
  const ship=await getShipmentRow(tenant,awb);
  if(!ship)throw new HttpError(404,"Unknown shipment");
  return withContactLock(tenant,ship,async()=>withDbClient(async client=>{
    await client.query("BEGIN");
    try{
      await q("SELECT 1 FROM shipments WHERE tenant=$1 AND awb=$2 FOR UPDATE",[tenant,awb]);
      const blocked=await q(`SELECT 1 FROM conversations WHERE tenant=$1 AND awb=$2 AND status NOT IN ('closed','completed')
        UNION ALL SELECT 1 FROM tms_actions WHERE tenant=$1 AND awb=$2 AND status IN ('pending','unknown','reconcile')`,[tenant,awb]);
      if(blocked.length)throw new HttpError(409,"Resolve active cases and uncertain TMS writes before anonymizing");
      const unsettled=await q(`SELECT 1 FROM message_outbox o JOIN conversations c ON c.id=o.conversation_id WHERE c.tenant=$1 AND c.awb=$2 AND o.status IN ('sending','uncertain')`,[tenant,awb]);
      if(unsettled.length)throw new HttpError(409,"Reconcile uncertain message deliveries first");
      await q("INSERT INTO privacy_tombstones(tenant,awb) VALUES($1,$2) ON CONFLICT DO NOTHING",[tenant,awb]);
      // Keep any existing consent hash and AWB opt-out. Revoke live consent, do not erase opt-outs.
      await q("UPDATE messaging_consent SET revoked_at=COALESCE(revoked_at,now()),evidence='erased' WHERE tenant=$1 AND contact_hash=$2",[tenant,contactHash(tenant,ship)]);
      await q(`UPDATE message_outbox SET status='suppressed',updated_at=now() WHERE conversation_id IN(SELECT id FROM conversations WHERE tenant=$1 AND awb=$2) AND status IN ('queued','retry')`,[tenant,awb]);
      await q("DELETE FROM messaging_links WHERE tenant=$1 AND conversation_id IN(SELECT id FROM conversations WHERE tenant=$1 AND awb=$2)",[tenant,awb]);
      await q("UPDATE message_inbox SET body_enc=NULL,status=CASE WHEN status='queued' THEN 'erased' ELSE status END WHERE tenant=$1 AND conversation_id IN(SELECT id FROM conversations WHERE tenant=$1 AND awb=$2)",[tenant,awb]);
      await q("UPDATE eval_idempotency SET response_enc=NULL WHERE tenant=$1 AND awb=$2",[tenant,awb]);
      await q("UPDATE messages SET text='[anonymized]' WHERE conversation_id IN(SELECT id FROM conversations WHERE tenant=$1 AND awb=$2)",[tenant,awb]);
      await q(`UPDATE conversations SET state='{}',api_key_enc=NULL,outcome=CASE WHEN outcome IS NULL THEN NULL ELSE jsonb_build_object('action',outcome->'action','confirmed',outcome->'confirmed') END WHERE tenant=$1 AND awb=$2`,[tenant,awb]);
      await q("UPDATE tms_actions SET payload='{}',error=NULL WHERE tenant=$1 AND awb=$2",[tenant,awb]);
      await q("UPDATE audit_log SET detail='{}' WHERE tenant=$1 AND awb=$2",[tenant,awb]);
      await q("UPDATE shipments SET customer_name=NULL,phone=NULL,address=NULL,courier_remark=NULL,anonymized_at=now() WHERE tenant=$1 AND awb=$2",[tenant,awb]);
      await audit(tenant,"privacy","shipment.anonymized",{},awb);
      await client.query("COMMIT");return {anonymized:true};
    }catch(e){await client.query("ROLLBACK");throw e;}
  }));
}
export async function retention(tenant:string,dryRun=true){
  const days=Number(process.env.RETENTION_DAYS||0);
  if(!Number.isInteger(days)||days<1||days>3650)throw new HttpError(409,"Configure RETENTION_DAYS (1–3650)");
  const rows=await q<{awb:string}>(`SELECT s.awb FROM shipments s WHERE s.tenant=$1 AND anonymized_at IS NULL AND s.updated_at<now()-make_interval(days=>$2)
    AND EXISTS(SELECT 1 FROM conversations c WHERE c.tenant=s.tenant AND c.awb=s.awb AND c.status IN ('closed','completed'))
    AND NOT EXISTS(SELECT 1 FROM conversations c WHERE c.tenant=s.tenant AND c.awb=s.awb AND c.status NOT IN ('closed','completed'))
    AND NOT EXISTS(SELECT 1 FROM tms_actions a WHERE a.tenant=s.tenant AND a.awb=s.awb AND a.status IN ('pending','unknown','reconcile'))
    ORDER BY s.updated_at LIMIT 100`,[tenant,days]);
  if(dryRun)return {eligible:rows.length,anonymized:0};
  let n=0;for(const row of rows){try{await anonymizeShipment(tenant,row.awb);n++;}catch(e){if(!(e instanceof HttpError))throw e;}}
  return {eligible:rows.length,anonymized:n};
}
export async function cleanupSecurityRecords(){
  await q("DELETE FROM auth_sessions WHERE expires_at<=now()");
  await q("DELETE FROM auth_reset_tokens WHERE expires_at<=now()");
  await q("DELETE FROM auth_attempts WHERE interval_start<now()-interval '1 day'");
  await q("UPDATE eval_idempotency SET response_enc=NULL WHERE created_at<now()-interval '24 hours' AND response_enc IS NOT NULL");
}
