import { z } from "zod";
import { startConversation } from "@/lib/agent/engine";
import { evalResponse, requireEval, limitEval, evalReplay } from "@/lib/eval";
import { body, handle } from "@/lib/http";
import { makeEvalCtx } from "@/lib/tenant";

export const maxDuration = 60;
const schema = z.object({ awb: z.string().min(1).max(64), tms_api_key: z.string().min(1).max(200) }).strict();

export const POST = handle(async (req) => {
  requireEval();
  const { awb, tms_api_key } = await body(req, schema);
  await limitEval(tms_api_key);
  return evalReplay(req,"create:"+tms_api_key,{awb},makeEvalCtx(tms_api_key).tenant,awb,async()=>{
  const started = await startConversation(makeEvalCtx(tms_api_key), awb, "eval");
  const res = await evalResponse(started!.conversation, started!.reply,true);
  return Response.json(res, { status: 201 });
  });
});
