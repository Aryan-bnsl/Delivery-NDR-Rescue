import { z } from "zod";
import { handleMessage } from "@/lib/agent/engine";
import { safeEqual, decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { evalResponse, requireEval, limitEval, evalReplay } from "@/lib/eval";
import { body, handle, HttpError } from "@/lib/http";
import { sendReminder } from "@/lib/jobs";
import { getConversation } from "@/lib/repo";
import { makeEvalCtx } from "@/lib/tenant";

export const maxDuration = 60;
const schema = z.object({ text: z.string().max(1000) }).strict();

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  requireEval();
  const { id } = await params;
  const { text } = await body(req, schema);
  const c = await getConversation(id);
  if (!c || c.source !== "eval" || !c.api_key_enc) throw new HttpError(404, "Unknown conversation");
  if (env().EVAL_REQUIRE_KEY && !safeEqual(req.headers.get("authorization") ?? "",`Bearer ${decrypt(c.api_key_enc)}`)) throw new HttpError(401,"Unauthorized");
  await limitEval(decrypt(c.api_key_enc));
  return evalReplay(req,"message:"+id,{text},c.tenant,c.awb,async()=>{
  // Evaluation hook: empty text stands for "the customer stayed silent".
  if (!text.trim()) {
    const r = await sendReminder(id);
    return Response.json(await evalResponse((await getConversation(id))!, r.action === "reminded" ? r.reply : null));
  }
  const turn = await handleMessage(makeEvalCtx(decrypt(c.api_key_enc!)), id, text);
  return Response.json(await evalResponse(turn.conversation, turn.reply));
  });
});
