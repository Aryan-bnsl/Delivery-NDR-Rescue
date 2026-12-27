import { getConversation } from "@/lib/repo";
import { z } from "zod";
import { handleMessage } from "@/lib/agent/engine";
import { body, handle, HttpError } from "@/lib/http";
import { makeCtx } from "@/lib/tenant";
export const maxDuration = 60;

/** Simulates a customer message (there is no real WhatsApp provider connected). */
export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { text } = await body(req, z.object({ text: z.string().trim().min(1).max(1000) }));
  const c=await getConversation((await params).id);
  if(!c || c.tenant!==makeCtx().tenant || c.source==="live" || c.source==="eval") throw new HttpError(404,"Unknown simulator conversation");
  const t = await handleMessage(makeCtx(), (await params).id, text);
  return { reply: t.reply, status: t.conversation.status, outcome: t.conversation.outcome };
});
