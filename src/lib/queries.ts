import { q } from "./db";
import { env } from "./env";
import { maskPhone } from "./mask";
import type { ShipmentRow } from "./repo";

export async function metrics(tenant: string) {
  const [k] = await q<Record<string, string | null>>(
    `WITH ok AS (SELECT DISTINCT awb, kind FROM tms_actions WHERE tenant=$1 AND status='succeeded'),
     rto AS (SELECT awb FROM ok WHERE kind='rto'),
     rescued AS (SELECT DISTINCT awb FROM ok WHERE kind IN ('reattempt','address','payment-mode') AND awb NOT IN (SELECT awb FROM rto))
     SELECT
      (SELECT count(*) FROM shipments WHERE tenant=$1) AS total,
      (SELECT count(DISTINCT c.awb) FROM conversations c JOIN messages m ON m.conversation_id=c.id AND m.role='agent' WHERE c.tenant=$1 AND c.source<>'live') AS contacted,
      (SELECT count(*) FROM rescued) AS rescued,
      (SELECT count(*) FROM rto) AS rto,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM resolved_at-created_at)/60) FROM conversations WHERE tenant=$1 AND resolved_at IS NOT NULL) AS median_minutes,
      (SELECT avg(extract(epoch FROM resolved_at-created_at)/60) FROM conversations WHERE tenant=$1 AND resolved_at IS NOT NULL) AS avg_minutes,
      (SELECT count(*) FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.tenant=$1 AND c.source<>'live' AND m.role IN ('agent','human')) AS sent,
      (SELECT count(DISTINCT c.awb) FROM message_outbox o JOIN conversations c ON c.id=o.conversation_id WHERE o.tenant=$1 AND o.provider_status IN ('delivered','read')) AS delivered_contacts,
      (SELECT count(*) FROM message_outbox WHERE tenant=$1 AND provider_status IN ('sent','delivered','read')) AS provider_sent,
      (SELECT count(*) FROM message_outbox WHERE tenant=$1 AND status IN ('failed','uncertain')) AS messaging_issues,
      (SELECT coalesce(sum(llm_cost_inr),0) FROM conversations WHERE tenant=$1) AS llm_cost`,
    [tenant],
  );
  const n = (v: string | null) => Number(v ?? 0);
  const cost = (n(k.sent)+n(k.provider_sent)) * env().MESSAGE_COST_INR + n(k.llm_cost);
  const reasons = await q<{ name: string; value: number }>("SELECT coalesce(reason_code,'UNKNOWN') AS name, count(*)::int AS value FROM shipments WHERE tenant=$1 GROUP BY 1 ORDER BY 2 DESC", [tenant]);
  const languages = await q<{ name: string; value: number }>("SELECT coalesce(preferred_language,'not set') AS name, count(*)::int AS value FROM shipments WHERE tenant=$1 GROUP BY 1 ORDER BY 2 DESC", [tenant]);
  const recent = await q("SELECT id,awb,actor,action,created_at FROM audit_log WHERE tenant=$1 ORDER BY id DESC LIMIT 12", [tenant]);
  return {
    total: n(k.total),
    contacted: n(k.contacted),
    deliveredContacts:n(k.delivered_contacts),providerSent:n(k.provider_sent),messagingIssues:n(k.messaging_issues),
    rescued: n(k.rescued),
    rto: n(k.rto),
    rescueRate: n(k.contacted) ? (100 * n(k.rescued)) / n(k.contacted) : 0,
    avgResolutionMinutes: k.avg_minutes == null ? null : Number(k.avg_minutes),
    medianResolutionMinutes: k.median_minutes == null ? null : Number(k.median_minutes),
    rtoRate: n(k.total) ? 100*n(k.rto)/n(k.total) : 0,
    simulatedMessages:n(k.sent), estimatedTotalCost:cost,
    costPerRescue: n(k.rescued) ? cost / n(k.rescued) : null,
    reasons,
    languages,
    recent,
  };
}

export async function listShipments(tenant: string, f: { q?: string; reason?: string; language?: string; outcome?: string; page: number }) {
  const where = ["s.tenant=$1"];
  const params: unknown[] = [tenant];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll("?", `$${params.length}`)); };
  if (f.q) add("(s.awb ILIKE ? OR s.customer_name ILIKE ?)", `%${f.q.replace(/[%_\\]/g, "\\$&")}%`);
  if (f.reason) add("s.reason_code=?", f.reason);
  if (f.language) add("coalesce(s.preferred_language,'not set')=?", f.language);
  if (f.outcome === "none") where.push("s.recovery_outcome IS NULL");
  else if (f.outcome) add("s.recovery_outcome=?", f.outcome);
  params.push(25, (f.page - 1) * 25);
  const rows = await q<ShipmentRow & { total: string }>(
    `SELECT s.*, count(*) OVER() AS total FROM shipments s WHERE ${where.join(" AND ")}
     ORDER BY s.last_communication_at DESC NULLS LAST, s.attempted_at DESC NULLS LAST, s.awb LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { total: Number(rows[0]?.total ?? 0), pageSize: 25, rows: rows.map(publicShipment) };
}

/** What the browser is allowed to see: phone masked, no internal columns. */
export function publicShipment(s: ShipmentRow) {
  return {
    awb: s.awb, brand: s.brand, customer_name: s.customer_name, phone: maskPhone(s.phone), reason_code: s.reason_code,
    courier_remark: s.courier_remark, attempt_no: s.attempt_no, attempted_at: s.attempted_at, language: s.preferred_language,
    payment_mode: s.payment_mode, cod_amount: s.cod_amount, address: s.address, status: s.tms_status,
    recovery_outcome: s.recovery_outcome, last_communication_at: s.last_communication_at,
  };
}

export async function listConversations(tenant: string, f: { status?: string; mode?: string; language?: string; q?: string }) {
  return q(
    `SELECT c.id,c.awb,c.source,c.mode,c.status,c.language,c.outcome,c.updated_at,s.customer_name,
      (SELECT text FROM messages m WHERE m.conversation_id=c.id ORDER BY m.id DESC LIMIT 1) AS last_message
     FROM conversations c LEFT JOIN shipments s ON s.tenant=c.tenant AND s.awb=c.awb
     WHERE c.tenant=$1 AND ($2='' OR c.status=$2) AND ($3='' OR c.mode=$3) AND ($4='' OR c.language=$4)
       AND ($5='' OR c.awb ILIKE '%'||$5||'%' OR s.customer_name ILIKE '%'||$5||'%')
     ORDER BY c.updated_at DESC LIMIT 100`,
    [tenant, f.status ?? "", f.mode ?? "", f.language ?? "", f.q ?? ""],
  );
}
