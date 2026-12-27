import { handle } from "@/lib/http";
import { intelligence } from "@/lib/intelligence";
import { makeCtx } from "@/lib/tenant";
export const dynamic="force-dynamic";
export const GET=handle(async()=>intelligence(makeCtx().tenant));
