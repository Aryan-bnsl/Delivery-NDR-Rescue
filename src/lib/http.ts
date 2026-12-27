import { authorize, AuthError } from "./auth";
import { asActor } from "./actor";
import { z, ZodError } from "zod";
import { OptedOutError } from "./agent/engine";
import { TmsError } from "./tms/client";
import { RateLimitedError } from "./tms/ratelimit";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  if (Number(req.headers.get("content-length") ?? 0) > 16000) throw new HttpError(413,"Request too large");
  const raw=await req.text();
  if (raw.length>16000) throw new HttpError(413,"Request too large");
  try { return schema.parse(JSON.parse(raw)); } catch(e) {
    if (e instanceof ZodError) throw e;
    throw new HttpError(400,"Body must be JSON");
  }
}

export function handle<A extends unknown[]>(fn: (req: Request, ...args: A) => Promise<unknown>) {
  return async (req: Request, ...args: A): Promise<Response> => {
    try {
      const path=new URL(req.url).pathname;
      const isolated = ["/api/eval/","/api/webhooks/","/api/cron/","/api/auth/","/api/health"].some(p=>path.startsWith(p));
      const user = path.startsWith("/api/") && !isolated ? await authorize(req,path==="/api/admin" || path.startsWith("/api/privacy") || path.startsWith("/api/messaging")) : null;
      const out = user ? await asActor(user,()=>fn(req,...args)) : await fn(req,...args);
      return out instanceof Response ? out : Response.json(out);
    } catch (e) {
      const fail = (status: number, error: string) => Response.json({ error }, { status });
      if (e instanceof HttpError || e instanceof AuthError) return fail(e.status, e.message);
      if (e instanceof ZodError) return fail(400, `Invalid request: ${e.issues.map((i) => i.path.join(".") || i.message).join(", ")}`);
      if (e instanceof OptedOutError) return fail(409, e.message);
      if (e instanceof RateLimitedError) return fail(429, e.message);
      if (e instanceof TmsError) return fail(e.status === 404 ? 404 : e.status === 401 || e.status === 403 ? 401 : 502, e.message);
      const msg = (e as Error).message;
      if (msg === "Unknown conversation" || msg === "Unknown shipment") return fail(404, msg);
      console.error("request failed:", (e as Error).name);
      return fail(500, "Internal error");
    }
  };
}
