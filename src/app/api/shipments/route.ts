import { handle } from "@/lib/http";
import { listShipments } from "@/lib/queries";
import { makeCtx } from "@/lib/tenant";
export const dynamic = "force-dynamic";
export const GET = handle(async (req) => {
  const p = new URL(req.url).searchParams;
  return listShipments(makeCtx().tenant, {
    q: p.get("q") ?? undefined, reason: p.get("reason") ?? undefined, language: p.get("language") ?? undefined,
    outcome: p.get("outcome") ?? undefined, page: Math.min(10000,Math.max(1,Math.floor(Number(p.get("page")) || 1))),
  });
});
