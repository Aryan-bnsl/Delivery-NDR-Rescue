/** Creates a disposable sandbox tenant and stores credentials locally, never prints them. */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { env } from "../src/lib/env";
import { z } from "zod";
async function main(){
 const e=env();
 if(process.env.CREATE_SANDBOX_TENANT!=="true") throw Error("Set CREATE_SANDBOX_TENANT=true to explicitly create a new sandbox tenant");
 const res=await fetch(e.TMS_BASE_URL.replace(/\/$/,"")+"/v1/sandbox/tenants",{method:"POST",headers:{"content-type":"application/json","idempotency-key":randomUUID()},body:JSON.stringify({name:"NDR Rescue pilot"}),signal:AbortSignal.timeout(15000)});
 if(!res.ok) throw Error("Sandbox tenant creation returned "+res.status);
 const d=z.object({tenant_id:z.string().regex(/^[A-Za-z0-9_-]+$/),api_key:z.string().regex(/^[A-Za-z0-9_-]+$/),ndr_events:z.number()}).parse(await res.json());
 writeFileSync(".env.tms",`TMS_TENANT_ID=${d.tenant_id}\nTMS_API_KEY=${d.api_key}\nDEMO_MODE=false\n`,{mode:0o600,flag:"wx"});
 console.log(`Created isolated sandbox tenant with ${d.ndr_events} events. Credentials saved in ignored .env.tms; transfer to server-side .env securely.`);
}
main().catch(e=>{console.error("Tenant creation failed:",e.name);process.exitCode=1});
