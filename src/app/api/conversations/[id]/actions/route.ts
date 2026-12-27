import { deskAction, deskSchema } from "@/lib/desk";
import { body, handle } from "@/lib/http";
import { makeCtx } from "@/lib/tenant";
export const maxDuration = 60;
export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) =>
  deskAction(makeCtx(), (await params).id, await body(req, deskSchema)),
);
