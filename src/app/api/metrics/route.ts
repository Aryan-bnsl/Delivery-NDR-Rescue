import { handle } from "@/lib/http";
import { metrics } from "@/lib/queries";
import { makeCtx } from "@/lib/tenant";
export const dynamic = "force-dynamic";
export const GET = handle(async () => metrics(makeCtx().tenant));
