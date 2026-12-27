import { q } from "../db";
import { sha256 } from "../crypto";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { dayOffset, weekday } from "../dates";
import { now } from "../env";

/**
 * DEMO MODE ONLY. An in-memory stand-in that follows the documented TMS contract.
 * Nothing here is a real TMS operation. Synthetic modifications are persisted in PostgreSQL.
 */
type Row = Record<string, unknown> & { awb: string; status: string; timeline: unknown[] };
const tenants = new Map<string, Map<string, Row>>();
export const mockWrites: { awb: string; kind: string; body: unknown; key: string }[] = [];

const UNSERVICEABLE = new Set(["999999", "000000", "123456"]);

export function resetMock() {
  tenants.clear();
  mockWrites.length = 0;
}

async function store(auth: string) {
  let s = tenants.get(auth);
  if (!s) {
    s = new Map();
    const file = readFileSync(path.join(process.cwd(), "data/ndr_events.jsonl"), "utf8");
    for (const line of file.split("\n").filter(Boolean)) {
      const r = JSON.parse(line);
      const sanitized=auth.startsWith("Bearer public-demo-")?{...r,courier_remark:"Synthetic NDR event",customer:{name:"Demo Customer "+r.awb.slice(-6),phone:"demo:"+sha256(String(r.customer?.phone??r.awb)).slice(0,24),preferred_language:r.customer?.preferred_language??"en"},address:{line1:"1, Demo Street",city:"Delhi",pincode:"110016"}}:r;
      s.set(r.awb, { ...sanitized, status: "ndr_open", timeline: [] });
    }
    tenants.set(auth, s);
  }
  for(const row of await q<{row_data:Row}>("SELECT row_data FROM demo_shipments WHERE key_hash=$1",[sha256(auth)])) s.set(row.row_data.awb,row.row_data);
  return s;
}
async function persist(auth:string,row:Row) {
  await q("INSERT INTO demo_shipments(key_hash,awb,row_data) VALUES ($1,$2,$3) ON CONFLICT(key_hash,awb) DO UPDATE SET row_data=EXCLUDED.row_data",[sha256(auth),row.awb,JSON.stringify(row)]);
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export const mockFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const headers = new Headers(init?.headers);
  const auth = headers.get("authorization");
  if (!auth?.startsWith("Bearer ") || auth.length < 8) return json(401, { error: "unauthorized" });
  const db = await store(auth);
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  const p = url.pathname;

  if (method === "GET" && p === "/v1/ndr") {
    const page = Number(url.searchParams.get("page") ?? 1);
    const per = Number(url.searchParams.get("per_page") ?? 50);
    const open = url.searchParams.get("status") !== "closed";
    const filterAwb = url.searchParams.get("awb");
    const all = [...db.values()].filter((r) => (r.status === "ndr_open") === open && (!filterAwb || r.awb === filterAwb));
    return json(200, { data: all.slice((page - 1) * per, page * per), next_page: page * per < all.length ? page + 1 : null });
  }
  const pin = p.match(/^\/v1\/pincodes\/(.+)$/);
  if (method === "GET" && pin) {
    const ok = /^[1-9]\d{5}$/.test(pin[1]) && !UNSERVICEABLE.has(pin[1]);
    return json(200, { pincode: pin[1], serviceable: ok });
  }
  if (method === "POST" && p === "/v1/webhooks") return json(201, { ok: true, url: body.url });
  if (method === "POST" && p === "/v1/sandbox/ndr") {
    const idem=headers.get("idempotency-key");
    if(idem) {
      const [prior]=await q<{response:unknown}>("SELECT response FROM demo_idempotency WHERE key_hash=$1 AND idem_key=$2",[sha256(auth),idem]);
      if(prior) return json(200,prior.response);
    }
    const n = randomUUID().replaceAll("-", "");
    const row: Row = {
      ndr_id: `NDRDEMO${n}`, awb: `DLVDEMO${n}`, brand: "Demo Brand", reason_code: body.reason_code, courier_remark: "Demo NDR",
      attempt_no: 1, attempted_at: now().toISOString(), payment_mode: "COD", cod_amount: 499, status: "ndr_open", timeline: [],
      customer: { name: body.customer_name, phone: `demo:${n}`, preferred_language: body.language },
      address: { line1: "1, Demo Street", city: "Delhi", pincode: "110016" },
    };
    db.set(row.awb, row);
    await persist(auth,row);
    if(idem) await q("INSERT INTO demo_idempotency(key_hash,idem_key,response) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[sha256(auth),idem,JSON.stringify(row)]);
    return json(201, row);
  }
  const m = p.match(/^\/v1\/shipments\/([^/]+)(?:\/(reattempt|address|payment-mode|rto|opt-out))?$/);
  if (!m) return json(404, { error: "not found" });
  const row = db.get(decodeURIComponent(m[1]));
  if (!row) return json(404, { error: "unknown awb" });
  if (method === "GET" && !m[2]) return json(200, row);
  if (method !== "POST" || !m[2]) return json(405, { error: "method not allowed" });

  const idem = headers.get("idempotency-key");
  if (idem) {
    const [previous] = await q<{response:unknown}>("SELECT response FROM demo_idempotency WHERE key_hash=$1 AND idem_key=$2",[sha256(auth),idem]);
    if(previous) return json(200,previous.response);
  }
  if (m[2] === "reattempt") {
    const off = dayOffset(now(), String(body.date));
    if (off < 0 || off > 3 || weekday(body.date) === 0) return json(422, { error: "invalid date" });
    row.status = "reattempt_scheduled";
    row.next_attempt={date:body.date,slot:body.slot};
  }
  if (m[2] === "address") {
    if (UNSERVICEABLE.has(body.pincode)) return json(422, { error: "pincode not serviceable" });
    row.address = body;
    row.status = "address_updated";
  }
  if (m[2] === "payment-mode") row.payment_mode = "prepaid_pending";
  if (m[2] === "rto") row.status = "rto_confirmed";
  if (m[2] === "opt-out") row.opted_out = true;
  row.timeline.push({ at: now().toISOString(), event: m[2] });
  mockWrites.push({ awb: row.awb, kind: m[2], body, key: idem ?? "" });
  const out = { ok: true, awb: row.awb, status: row.status };
  await persist(auth,row);
  if (idem) await q("INSERT INTO demo_idempotency(key_hash,idem_key,response) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",[sha256(auth),idem,JSON.stringify(out)]);
  return json(200, out);
};
