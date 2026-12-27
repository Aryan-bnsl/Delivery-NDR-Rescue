/**
 * Checks YOUR real TMS sandbox. Read-only by default.
 *   npm run smoke              reads one NDR page, one shipment, one pincode
 *   npm run smoke -- --write   also creates a test NDR and books it (twice, to check de-duplication)
 * Values are masked: only response shapes are printed, so the output is safe to share.
 */
import { randomUUID } from "node:crypto";
import { env } from "../src/lib/env";
import { validDates } from "../src/lib/dates";
import { TmsClient } from "../src/lib/tms/client";
import { parseNdrPage, parsePincode, parseShipment } from "../src/lib/tms/types";

const shape = (v: unknown, d = 0): unknown =>
  Array.isArray(v) ? (v.length ? [shape(v[0], d + 1), `…${v.length} items`] : [])
  : v && typeof v === "object" ? (d > 3 ? "object" : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x, d + 1)])))
  : v === null ? "null" : typeof v;

async function main() {
  const e = env();
  if (!e.TMS_API_KEY) throw new Error("Set TMS_API_KEY in .env first");
  let failed = false;
  const raws: unknown[] = [];
  const spy: typeof fetch = async (u, i) => {
    const r = await fetch(u, i);
    raws.push(await r.clone().json().catch(() => null));
    console.log(`${i?.method ?? "GET"} ${new URL(String(u)).pathname} -> ${r.status}`);
    return r;
  };
  const tms = new TmsClient({ apiKey: e.TMS_API_KEY, fetchImpl: spy, limiter: async () => new Promise((r) => setTimeout(r, 2100)) });

  async function check(name: string, fn: () => Promise<unknown>, parse: (raw: unknown) => unknown) {
    try {
      raws.length = 0;
      await fn();
      const raw = raws.at(-1);
      console.log(JSON.stringify(shape(raw), null, 1));
      parse(raw);
      console.log(`OK   ${name}\n`);
    } catch (err) {
      failed = true;
      console.log(`FAIL ${name}: ${(err as Error).message}\n`);
    }
  }

  let awb = "";
  await check("NDR list", () => tms.listNdr(1, 50), (r) => { awb = parseNdrPage(r).items[0]?.awb ?? ""; if (!awb) throw new Error("no items"); });
  if (awb) await check("shipment", () => tms.getShipmentRaw(awb), parseShipment);
  await check("pincode", () => tms.checkPincode("110016"), parsePincode);

  if (process.argv.includes("--write")) {
    let test = "";
    await check("sandbox NDR", () => tms.createSandboxNdr({ reason_code: "CUSTOMER_NOT_REACHABLE", language: "en", customer_name: "Smoke Test" }, randomUUID()), (r) => { test = parseShipment(r).awb; });
    if (test) {
      const payload = { date: validDates(new Date()).at(-1)!, slot: "evening", note: "smoke test" };
      const key = randomUUID();
      await check("re-attempt", () => tms.write(test, "reattempt", payload, key), () => {});
      await check("re-attempt replay (same key)", () => tms.write(test, "reattempt", payload, key), () => {});
      await check("timeline (re-attempt should appear once)", () => tms.getShipmentRaw(test), (r) => console.log("Timeline entries:", ((r as { timeline?: unknown[] }).timeline ?? []).length));
    }
  }
  process.exit(failed ? 1 : 0);
}
main().catch((err) => { console.error(err.message); process.exit(1); });
