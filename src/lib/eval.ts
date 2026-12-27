import { q } from "./db";
import { decrypt, encrypt, sha256 } from "./crypto";
import { env } from "./env";
import { HttpError } from "./http";
import { listMessages, type Conversation } from "./repo";

export function requireEval() {
  if (!env().EVAL_API_ENABLED) throw new HttpError(404, "Not found");
  requireContract();
}

/** Actual India AI Open Round 2 FDE Build public contract: only replies for this turn. */
export async function evalResponse(c: Conversation, reply: string | null, creation=false) {
  if((process.env.EVAL_CONTRACT||"official-v1")==="official-v1"){
    const messages=reply===null?[]:[{text:reply}];
    return creation?{conversation_id:c.id,messages}:{messages};
  }
  // Explicit backwards-compatible local adapter for existing clients/tests only.
  return {
    id: c.id, conversation_id: c.id, awb: c.awb, language: c.language,
    status: c.status, reply, outcome: c.outcome,
    messages: (await listMessages(c.id)).map((m) => ({ role: m.role, text: m.text })),
  };
}

export async function limitEval(key:string) {
  const [row]=await q<{requests:number}>(`INSERT INTO eval_rate_buckets(key_hash,minute,requests) VALUES ($1,date_trunc('minute',now()),1)
    ON CONFLICT(key_hash,minute) DO UPDATE SET requests=eval_rate_buckets.requests+1 RETURNING requests`,[sha256(key)]);
  if(row.requests>90) throw new HttpError(429,"Evaluation request limit reached");
  await q("DELETE FROM eval_rate_buckets WHERE minute< now()-interval '10 minutes'");
}

/** Explicit version selection; do not silently invent another response. */
export function requireContract() {
  const mode=process.env.EVAL_CONTRACT||"official-v1";
  if(!["official-v1","legacy-v1"].includes(mode))throw new HttpError(503,"Evaluation contract not configured");
}

/** Optional replay protection for the legacy adapter; never invent an official field. */
export async function evalReplay(req:Request, scope:string, input:object, tenant:string, awb:string, fn:()=>Promise<Response>){
  const key=req.headers.get("idempotency-key");
  if(!key)return fn();
  if(key.length>128 || !/^[\w.:-]+$/.test(key))throw new HttpError(400,"Invalid Idempotency-Key");
  const sh=sha256(scope),kh=sha256(key),rh=sha256(JSON.stringify(input));
  const claim=await q("INSERT INTO eval_idempotency(scope_hash,key_hash,request_hash,tenant,awb) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING 1",[sh,kh,rh,tenant,awb]);
  if(!claim.length){
    const [prev]=await q<{request_hash:string;response_enc:string|null;response_status:number|null}>("SELECT request_hash,response_enc,response_status FROM eval_idempotency WHERE scope_hash=$1 AND key_hash=$2",[sh,kh]);
    if(prev.request_hash!==rh)throw new HttpError(409,"Idempotency key already used with different input");
    if(!prev.response_enc)throw new HttpError(409,"Request outcome uncertain or in progress; reconcile before retrying");
    return new Response(decrypt(prev.response_enc),{status:prev.response_status??200,headers:{"Content-Type":"application/json"}});
  }
  const response=await fn();
  await q("UPDATE eval_idempotency SET response_enc=$3,response_status=$4 WHERE scope_hash=$1 AND key_hash=$2",[sh,kh,encrypt(await response.clone().text()),response.status]);
  return response;
}
