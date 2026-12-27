import { actor as currentActor } from "./actor";
import { randomUUID } from "node:crypto";
import { q, withDbClient } from "./db";
import { redactObject } from "./mask";
import { sha256 } from "./crypto";
import type { Shipment } from "./tms/types";
import type { Lang } from "./language";
import type { ConvState, Outcome } from "./agent/state";

export type ShipmentRow = {
  tenant: string; awb: string; ndr_id: string | null; brand: string | null; reason_code: string | null; courier_remark: string | null;
  attempt_no: number; payment_mode: string | null; cod_amount: string | null; customer_name: string | null; phone: string | null;
  preferred_language: string | null; address: { line1?: string; landmark?: string; city?: string; pincode?: string } | null;
  tms_status: string | null; recovery_outcome: string | null; last_communication_at: Date | null; attempted_at: Date | null; anonymized_at?: Date | null;
};

export type Conversation = {
  id: string; tenant: string; awb: string; attempt_no: number; source: "eval" | "dashboard" | "outreach" | "live"; mode: "agent" | "human"; status: string;
  language: Lang; state: ConvState; outcome: Outcome | null; api_key_enc: string | null; reminder_sent_at: Date | null;
  resolved_at: Date | null; created_at: Date; updated_at: Date;
};

export async function upsertShipment(tenant: string, s: Shipment) {
  // Preserve erasure across re-syncs, including concurrent updates.
  if((await q("SELECT 1 FROM privacy_tombstones WHERE tenant=$1 AND awb=$2",[tenant,s.awb])).length) return getShipmentRow(tenant,s.awb);
  const rows = await q<ShipmentRow>(
    `INSERT INTO shipments (tenant,awb,ndr_id,brand,reason_code,courier_remark,attempt_no,attempted_at,payment_mode,cod_amount,customer_name,phone,preferred_language,address,tms_status)
     VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,1),$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (tenant,awb) DO UPDATE SET
       ndr_id=COALESCE(EXCLUDED.ndr_id,shipments.ndr_id), brand=COALESCE(EXCLUDED.brand,shipments.brand),
       reason_code=COALESCE(EXCLUDED.reason_code,shipments.reason_code), courier_remark=COALESCE(EXCLUDED.courier_remark,shipments.courier_remark),
       attempt_no=GREATEST(EXCLUDED.attempt_no,shipments.attempt_no),
       recovery_outcome=CASE WHEN EXCLUDED.attempt_no>shipments.attempt_no AND shipments.recovery_outcome IS DISTINCT FROM 'opt_out' THEN NULL ELSE shipments.recovery_outcome END,
       attempted_at=COALESCE(EXCLUDED.attempted_at,shipments.attempted_at),
       payment_mode=COALESCE(EXCLUDED.payment_mode,shipments.payment_mode), cod_amount=COALESCE(EXCLUDED.cod_amount,shipments.cod_amount),
       customer_name=COALESCE(EXCLUDED.customer_name,shipments.customer_name), phone=COALESCE(EXCLUDED.phone,shipments.phone),
       preferred_language=COALESCE(EXCLUDED.preferred_language,shipments.preferred_language),
       address=COALESCE(EXCLUDED.address,shipments.address), tms_status=COALESCE(EXCLUDED.tms_status,shipments.tms_status), updated_at=now()
     WHERE shipments.anonymized_at IS NULL RETURNING *`,
    [tenant, s.awb, s.ndr_id, s.brand, s.reason_code, s.courier_remark, s.attempt_no, s.attempted_at, s.payment_mode, s.cod_amount,
      s.customer?.name, s.customer?.phone, s.customer?.preferred_language, s.address ? JSON.stringify(s.address) : null, s.status],
  );
  if(!rows[0]) return getShipmentRow(tenant,s.awb);
  if (s.opted_out) await recordOptOut(tenant, rows[0]);
  return rows[0];
}

export const getShipmentRow = async (tenant: string, awb: string) =>
  (await q<ShipmentRow>("SELECT * FROM shipments WHERE tenant=$1 AND awb=$2", [tenant, awb]))[0];

export async function audit(tenant: string, actor: string, action: string, detail: object = {}, awb?: string, conversationId?: string) {
  await q("INSERT INTO audit_log (tenant,awb,conversation_id,actor,action,detail) VALUES ($1,$2,$3,$4,$5,$6)", [
    tenant, awb ?? null, conversationId ?? null, currentActor()?.id ?? actor, action, JSON.stringify(redactObject(detail)),
  ]);
}

export async function createConversation(c: {
  tenant: string; awb: string; attemptNo: number; source: Conversation["source"]; language: Lang; apiKeyEnc: string | null; state: ConvState;
}) {
  const rows = await q<Conversation>(
    `INSERT INTO conversations (id,tenant,awb,source,language,api_key_enc,state,attempt_no) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT DO NOTHING RETURNING *`,
    [randomUUID(), c.tenant, c.awb, c.source, c.language, c.apiKeyEnc, JSON.stringify(c.state),c.attemptNo],
  );
  return rows[0];
}

export const getConversation = async (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? (await q<Conversation>("SELECT * FROM conversations WHERE id=$1", [id]))[0] : undefined;

export async function saveConversation(c: Conversation) {
  await q(
    "UPDATE conversations SET mode=$2,status=$3,language=$4,state=$5,outcome=$6,resolved_at=$7,updated_at=now() WHERE id=$1",
    [c.id, c.mode, c.status, c.language, JSON.stringify(c.state), c.outcome ? JSON.stringify(c.outcome) : null, c.resolved_at],
  );
}

export async function addMessage(c: Conversation, role: "customer" | "agent" | "human" | "system", text: string, purpose="reply") {
  if (role === "agent" || role === "human") {
    const ship = await getShipmentRow(c.tenant, c.awb);
    if (await isOptedOut(c.tenant, ship)) return false;
  }
  await q(`WITH inserted AS (INSERT INTO messages(conversation_id,role,text) VALUES($1,$2,$3) RETURNING id)
    INSERT INTO message_outbox(id,tenant,conversation_id,message_id,purpose)
    SELECT $4,$5,$1,id,$6 FROM inserted
    WHERE $7='live' AND $2 IN ('agent','human')`,[c.id,role,text,randomUUID(),c.tenant,purpose,c.source]);
  await q("UPDATE shipments SET last_communication_at=now() WHERE tenant=$1 AND awb=$2", [c.tenant, c.awb]);
  await q("UPDATE conversations SET updated_at=now() WHERE id=$1", [c.id]);
  return true;
}

export const listMessages = (id: string) =>
  q<{ id: string; role: string; text: string; created_at: Date }>("SELECT id,role,text,created_at FROM messages WHERE conversation_id=$1 ORDER BY id", [id]);

/** Stable consent identity; preserve legacy hashes when checking existing records. */
function contactIdentity(s: { phone?: string | null; awb: string }) {
  const phone = s.phone?.trim();
  if (phone?.startsWith("demo:")) return phone;
  const digits = phone?.replace(/[^0-9]/g, "") ?? "";
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits.length >= 7 ? digits : s.awb;
}
export function hasContactIdentity(s:ShipmentRow) { return Boolean(s.phone && contactIdentity(s)!==s.awb); }
export const contactHash = (tenant: string, s: { phone?: string | null; awb: string }) => sha256(`${tenant}:${contactIdentity(s)}`);
const legacyHash = (tenant: string, s: { phone?: string | null; awb: string }) => sha256(`${tenant}:${s.phone || s.awb}`);

export async function recordOptOut(tenant: string, s: ShipmentRow) {
  await q("INSERT INTO opt_outs (tenant,contact_hash) VALUES ($1,$2),($1,$3) ON CONFLICT DO NOTHING", [tenant, contactHash(tenant, s), sha256(`${tenant}:${s.awb}`)]);
}
export async function isOptedOut(tenant: string, s: ShipmentRow | undefined) {
  if (!s || s.anonymized_at) return true; // fail closed for missing identity
  return (await q("SELECT 1 FROM opt_outs WHERE tenant=$1 AND contact_hash=ANY($2::text[])", [tenant, [contactHash(tenant,s), legacyHash(tenant,s), sha256(`${tenant}:${s.awb}`)]] )).length > 0;
}

/** Across all conversations for a customer, including reminders and human operations.
 * The DB session holds the lock until completion, including remote calls. */
export async function withContactLock<T>(tenant: string, ship: ShipmentRow, fn: () => Promise<T>): Promise<T> {
  return withDbClient(async (client) => {
    const key = contactHash(tenant, ship);
    await client.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [key]);
    try { return await fn(); }
    finally { await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [key]); }
  });
}
export async function withConversationLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const c = await getConversation(id);
  if (!c) throw new Error("Unknown conversation");
  const ship = await getShipmentRow(c.tenant,c.awb);
  if (!ship) throw new Error("Unknown shipment");
  return withContactLock(c.tenant,ship,fn);
}
