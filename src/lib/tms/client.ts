import { sha256 } from "../crypto";
import { env } from "../env";
import { dbLimiter, sleep, type Limiter } from "./ratelimit";
import { mockFetch } from "./mock";
import { parseNdrPage, parsePincode, parseShipment, type Shipment } from "./types";

export class TmsError extends Error {
  constructor(message: string, public status: number, public retryable: boolean) {
    super(message);
  }
}

export type WriteKind = "reattempt" | "address" | "payment-mode" | "rto" | "opt-out";

export type ClientOptions = {
  apiKey: string;
  demo?:boolean;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  limiter?: Limiter;
  sleepImpl?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  timeoutMs?: number;
};

/** The only code that talks to the TMS. It exposes a fixed set of endpoints. */
export class TmsClient {
  readonly keyHash: string;
  constructor(private o: ClientOptions) {
    this.keyHash = sha256(o.apiKey).slice(0, 24);
  }

  private async request(method: "GET" | "POST", path: string, body?: unknown, idempotencyKey?: string): Promise<unknown> {
    const e = env();
    const demo=this.o.demo??e.DEMO_MODE;
    const doFetch = this.o.fetchImpl ?? (demo ? mockFetch : fetch);
    const base = (this.o.baseUrl ?? e.TMS_BASE_URL).replace(/\/$/, "");
    const limiter = this.o.limiter ?? (demo && !this.o.fetchImpl ? async()=>{} : dbLimiter(20_000));
    const wait = this.o.sleepImpl ?? sleep;
    const attempts = this.o.maxAttempts ?? 4;
    let last = new TmsError("TMS request failed", 0, true);

    for (let i = 0; i < attempts; i++) {
      await limiter(this.keyHash); // every retry counts against the limit
      let retryAfter = 0;
      try {
        const res = await doFetch(`${base}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${this.o.apiKey}`,
            ...(body !== undefined ? { "content-type": "application/json" } : {}),
            ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000),
          cache: "no-store",
        });
        if (res.ok) {
          const result = await res.json().catch(() => ({}));
          if (method==="POST" && (result?.ok === false || result?.success === false || result?.error)) throw new TmsError("TMS returned an unconfirmed response",res.status,true);
          return result;
        }
        const retryable = res.status === 429 || res.status >= 500;
        const header = res.headers.get("retry-after");
        if (header) retryAfter = Number.isFinite(Number(header)) ? Number(header) * 1000 : Math.max(0, Date.parse(header) - Date.now());
        last = new TmsError(`TMS ${method} ${path.split("?")[0]} returned ${res.status}`, res.status, retryable);
        if (!retryable) throw last;
      } catch (err) {
        if (err instanceof TmsError) {
          if (!err.retryable) throw err;
        } else last = new TmsError(`TMS network error: ${(err as Error).name}`, 0, true);
      }
      if (i < attempts - 1) {
        // do not hold a web request open for a very long Retry-After
        if (retryAfter > 20_000) break;
        await wait(Math.max(retryAfter, 500 * 2 ** i + Math.random() * 200));
      }
    }
    throw last;
  }

  async listNdr(page = 1, perPage = 50, status: "open" | "closed" = "open") {
    return parseNdrPage(await this.request("GET", `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`));
  }
  async getShipmentRaw(awb: string) {
    return this.request("GET", `/v1/shipments/${encodeURIComponent(awb)}`);
  }
  async getShipment(awb: string) {
    const detail = parseShipment(await this.getShipmentRaw(awb));
    // Live detail omits NDR/customer fields. The exact AWB-filtered feed supplies them.
    if (!detail.customer?.phone) {
      for (const status of ["open", "closed"]) {
        const feed = parseNdrPage(await this.request("GET", `/v1/ndr?status=${status}&page=1&per_page=50&awb=${encodeURIComponent(awb)}`));
        const event = feed.items.find((s) => s.awb === awb);
        if (event) return { ...event, ...detail, customer: detail.customer ?? event.customer } satisfies Shipment;
      }
    }
    return detail;
  }
  async checkPincode(pincode: string) {
    try {
      return parsePincode(await this.request("GET", `/v1/pincodes/${encodeURIComponent(pincode)}`));
    } catch (e) {
      if (e instanceof TmsError && [400, 404, 422].includes(e.status)) return { serviceable: false };
      throw e;
    }
  }
  /** Writes always carry an Idempotency-Key; the signature makes it impossible to forget. */
  async write(awb: string, kind: WriteKind, payload: Record<string, string>, idempotencyKey: string) {
    return this.request("POST", `/v1/shipments/${encodeURIComponent(awb)}/${kind}`, payload, idempotencyKey);
  }
  async registerWebhook(url: string, idempotencyKey: string) {
    return this.request("POST", "/v1/webhooks", { url }, idempotencyKey);
  }
  async createSandboxNdr(input: { reason_code: string; language: string; customer_name: string }, idempotencyKey: string) {
    return this.request("POST", "/v1/sandbox/ndr", input, idempotencyKey);
  }
}
