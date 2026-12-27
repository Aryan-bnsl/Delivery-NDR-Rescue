import { z } from "zod";
import { startConversation } from "@/lib/agent/engine";
import { body, handle } from "@/lib/http";
import { listConversations } from "@/lib/queries";
import { makeCtx } from "@/lib/tenant";
export const dynamic = "force-dynamic";

export const GET = handle(async (req) => {
  const p = Object.fromEntries(new URL(req.url).searchParams);
  return { rows: await listConversations(makeCtx().tenant, p) };
});
export const POST = handle(async (req) => {
  const { awb } = await body(req, z.object({ awb: z.string().min(1).max(64) }));
  const s = await startConversation(makeCtx(), awb.trim(), "dashboard");
  return { id: s!.conversation.id };
});
