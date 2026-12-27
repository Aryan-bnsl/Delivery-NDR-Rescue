import { z } from "zod";

// The TMS does not publish response schemas, so parsing is deliberately tolerant.
// Run `npm run smoke` against the real sandbox to confirm the shapes.
const num = z.coerce.number().optional().nullable();
const str = z.coerce.string().optional().nullable();

export const shipmentSchema = z
  .object({
    ndr_id: str,
    awb: z.string(),
    brand: str,
    reason_code: str,
    courier_remark: str,
    attempt_no: num,
    attempted_at: str,
    payment_mode: str,
    cod_amount: num,
    status: str,
    opted_out: z.boolean().optional(),
    customer: z.object({ name: str, phone: str, preferred_language: str }).partial().passthrough().optional().nullable(),
    address: z.object({ line1: str, landmark: str, city: str, pincode: str }).partial().passthrough().optional().nullable(),
  })
  .passthrough();

export type Shipment = z.infer<typeof shipmentSchema>;

export function parseShipment(raw: unknown): Shipment {
  const o = (raw ?? {}) as Record<string, unknown>;
  const inner = (o.shipment ?? o.data ?? o) as Record<string, unknown>;
  const ndr = (inner.ndr ?? o.ndr ?? {}) as Record<string, unknown>;
  return shipmentSchema.parse({ ...ndr, ...inner });
}

export function parseNdrPage(raw: unknown): { items: Shipment[]; nextPage: number | null } {
  const o = (raw ?? {}) as Record<string, unknown>;
  const list = Array.isArray(raw) ? raw : [o.data, o.events, o.items, o.results, o.ndr_events, o.ndrs, o.ndr].find(Array.isArray);
  if (!list) throw new Error(`Unrecognised NDR list response (keys: ${Object.keys(o).join(", ")})`);
  const next = o.next_page ?? (o.meta as Record<string, unknown> | undefined)?.next_page ?? (o.pagination as Record<string, unknown> | undefined)?.next_page;
  return { items: (list as unknown[]).map(parseShipment), nextPage: next ? Number(next) : null };
}

export type Serviceability = { serviceable: boolean; city?: string };

export function parsePincode(raw: unknown): Serviceability {
  const o = (raw ?? {}) as Record<string, unknown>;
  const flag = o.serviceable ?? o.is_serviceable ?? o.serviceability;
  if (typeof flag !== "boolean") throw new Error(`Unrecognised pincode response (keys: ${Object.keys(o).join(", ")})`);
  return { serviceable: flag, city: typeof o.city === "string" ? o.city : undefined };
}
