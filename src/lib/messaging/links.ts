import { q } from "../db";
import { encrypt } from "../crypto";
import { contactHash, isOptedOut, type ShipmentRow, type Conversation } from "../repo";
import { e164, type Channel } from "./provider";
import { messagingReady, messagingCtx, sender } from "./config";
export async function eligible(tenant:string,ship:ShipmentRow,channel:Channel){
  if(!messagingReady() || messagingCtx().tenant!==tenant || !e164(sender(channel)) || !ship.phone || !e164(ship.phone) || await isOptedOut(tenant,ship)) return false;
  return (await q("SELECT 1 FROM messaging_consent WHERE tenant=$1 AND contact_hash=$2 AND channel=$3 AND revoked_at IS NULL",[tenant,contactHash(tenant,ship),channel])).length>0;
}
export async function linkConversation(c:Conversation,ship:ShipmentRow,channel:Channel){
  const rows=await q(`INSERT INTO messaging_links(tenant,contact_hash,channel,conversation_id,recipient_enc)
    VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(tenant,contact_hash,channel) DO UPDATE SET conversation_id=EXCLUDED.conversation_id,recipient_enc=EXCLUDED.recipient_enc,last_inbound_at=NULL
    WHERE EXISTS(SELECT 1 FROM conversations old WHERE old.id=messaging_links.conversation_id AND old.status IN ('closed','completed'))
    RETURNING 1`,[c.tenant,contactHash(c.tenant,ship),channel,c.id,encrypt(e164(ship.phone!)!)]);
  return rows.length>0;
}
/** An inbound yes cannot approve a proposal that was never sent to the customer. */
export async function lastProposalSent(c:Conversation, messageId?: string){
  if(c.source!=="live")return true;
  const [r]=await q<{provider_status:string}>(`SELECT o.provider_status FROM messages m LEFT JOIN message_outbox o ON o.message_id=m.id
    WHERE m.conversation_id=$1 AND m.role IN ('agent','human') AND ($2::bigint IS NULL OR m.id=$2) ORDER BY m.id DESC LIMIT 1`,[c.id,messageId??null]);
  return ["sent","delivered","read"].includes(r?.provider_status);
}
