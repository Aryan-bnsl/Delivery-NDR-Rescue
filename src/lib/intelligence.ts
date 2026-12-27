import { q } from "./db";
import { getShipmentRow,isOptedOut } from "./repo";
import { env } from "./env";

const guide: Record<string,{action:string; rationale:string}> = {
  CUSTOMER_NOT_REACHABLE:{action:"Offer reattempt",rationale:"Confirm a reachable date and delivery slot."},
  FUTURE_DELIVERY_REQUESTED:{action:"Schedule new slot",rationale:"Customer requested a different delivery time; confirm exact date and slot."},
  ADDRESS_ISSUE:{action:"Validate new address",rationale:"Collect house/street, landmark and serviceable pincode before confirmation."},
  COD_NOT_READY:{action:"Offer prepaid conversion",rationale:"Check if the customer wants the TMS payment link."},
  CUSTOMER_REFUSED:{action:"Clarify refusal",rationale:"Determine whether the customer wants a reattempt or explicitly requests RTO."},
};

/** Explainable policy baseline, not a predictive model. No delivery labels exist in pilot pack. */
export async function intelligence(tenant:string) {
  const reasons=await q<{reason_code:string; total:number; booked:number;rto:number;open:number}>(
    `SELECT COALESCE(reason_code,'UNKNOWN') AS reason_code,count(*)::int AS total,
       count(*) FILTER (WHERE recovery_outcome IN ('reattempt','address_update','prepaid'))::int AS booked,
       count(*) FILTER (WHERE recovery_outcome='rto')::int AS rto,
       count(*) FILTER (WHERE recovery_outcome IS NULL)::int AS open
       FROM shipments WHERE tenant=$1 GROUP BY 1 ORDER BY open DESC`,[tenant]);
  const queue=await q<{awb:string;reason_code:string;attempted_at:Date;status:string|null; mode:string|null; recovery_outcome:string|null}>(
    `SELECT s.awb,s.reason_code,s.attempted_at,c.status,c.mode,s.recovery_outcome FROM shipments s
     LEFT JOIN LATERAL (SELECT status,mode FROM conversations WHERE tenant=s.tenant AND awb=s.awb ORDER BY updated_at DESC LIMIT 1)c ON true
     WHERE s.tenant=$1 AND s.recovery_outcome IS NULL
     ORDER BY CASE WHEN c.status IN ('escalated','pending_tms') THEN 0 ELSE 1 END,s.attempted_at ASC NULLS LAST LIMIT 30`,[tenant]);
  const decisions=await q("SELECT id,awb,action,detail,created_at FROM audit_log WHERE tenant=$1 AND action LIKE 'intelligence.%' ORDER BY id DESC LIMIT 30",[tenant]);
  const recommend=(r: {reason_code:string;status?:string|null;mode?:string|null}) => r.status==="pending_tms" ? {action:"Reconcile TMS",rationale:"A write has not been confirmed; check the outbox."} : r.status==="escalated" || r.mode==="human" ? {action:"Human review",rationale:"The conversation has been escalated or taken over."} : r.status==="awaiting_confirmation" ? {action:"Wait for confirmation",rationale:"Customer consent is required before a write."} : guide[r.reason_code]??{action:"Investigate",rationale:"Unknown failure reason; operator review."};
  return { reasons:reasons.map(r=>({...r,...recommend(r)})),queue:await Promise.all(queue.map(async r=>{const opted=await isOptedOut(tenant,await getShipmentRow(tenant,r.awb));return {...r,...(opted?{action:"Suppress outreach",rationale:"Customer consent is withdrawn; never send messages."}:recommend(r)),estimatedMessageCost:opted?0:env().MESSAGE_COST_INR*3}})),decisions,
    predictionAvailable:false,predictionExplanation:"Pilot labels describe conversation actions, not final delivery success. A rescue-success probability would be misleading without observed reattempt deliveries.",
    llmConfigured:env().LLM_PROVIDER!=="none" && !!env().LLM_API_KEY && !!env().LLM_MODEL };
}
