import { actor } from "./actor";
import { sha256 } from "./crypto";
import { env } from "./env";
import { TmsClient, type ClientOptions } from "./tms/client";

export type Ctx = { tenant: string; apiKey: string; tms: TmsClient };

/** All data is scoped to a tenant so eval keys never mix with the operator's data. */
export function makeCtx(apiKey?: string, options: Partial<ClientOptions> = {}): Ctx {
  const e = env();
  const requester=actor();
  if(!apiKey && requester) return {tenant:requester.tenant,apiKey:requester.apiKey,tms:new TmsClient({apiKey:requester.apiKey,...options})};
  const key = apiKey || (e.DEMO_MODE ? "demo-key" : e.TMS_API_KEY);
  if (!key) throw new Error("TMS_API_KEY is not configured");
  const own = key === (e.DEMO_MODE ? "demo-key" : e.TMS_API_KEY);
  const tenant = own && e.TMS_TENANT_ID && !e.DEMO_MODE ? e.TMS_TENANT_ID : `k_${sha256(key).slice(0, 16)}`;
  return { tenant, apiKey: key, tms: new TmsClient({ apiKey: key, ...options }) };
}

/** Judge key always uses actual sandbox transport when EVAL_TMS_MODE=sandbox, even on a public synthetic demo deployment. */
export function makeEvalCtx(apiKey:string):Ctx{
  if(process.env.EVAL_TMS_MODE==="sandbox"){
    const e=env();
    const tenant=!e.DEMO_MODE&&apiKey===e.TMS_API_KEY&&e.TMS_TENANT_ID?e.TMS_TENANT_ID:`eval_live_${sha256(apiKey).slice(0,32)}`;
    return {tenant,apiKey,tms:new TmsClient({apiKey,demo:false})};
  }
  return makeCtx(apiKey);
}
