import { z } from "zod";
import { handle,body } from "@/lib/http";
import { makeCtx } from "@/lib/tenant";
import { anonymizeShipment,retention } from "@/lib/privacy";
const schema=z.discriminatedUnion("type",[
  z.object({type:z.literal("anonymize"),awb:z.string().min(1).max(64),confirm:z.literal(true)}).strict(),
  z.object({type:z.literal("retention"),dryRun:z.boolean(),confirm:z.boolean().optional()}).strict()
]);
export const POST=handle(async req=>{
  const input=await body(req,schema),tenant=makeCtx().tenant;
  if(input.type==="anonymize")return anonymizeShipment(tenant,input.awb);
  return retention(tenant,input.dryRun||input.confirm!==true);
});
