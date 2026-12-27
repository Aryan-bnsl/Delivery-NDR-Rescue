import { randomBytes, randomUUID, createHmac } from "node:crypto";
import bcrypt from "bcryptjs";
import { q, withDbClient } from "./db";
import { decrypt, encrypt, sha256, safeEqual } from "./crypto";
import { env } from "./env";
import { makeCtx } from "./tenant";
import type { Actor, Role } from "./actor";
import { audit } from "./repo";

export const SESSION_COOKIE = "ndr_session";
const TTL_S = 8 * 60 * 60;
const DUMMY_HASH = bcrypt.hashSync("nonexistent-account-dummy", 12);
export class AuthError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const publicDemoEnabled=()=>env().DEMO_MODE && process.env.AUTH_MODE==="public-demo" && env().APP_SECRET.length>=32;
function signDemo(value:string){return createHmac("sha256",env().APP_SECRET).update(value).digest("base64url");}
export async function createPublicDemo(){
  if(!publicDemoEnabled())throw new AuthError(404,"Demo unavailable");
  await throttle("demo-create",100);
  const payload="demo."+token()+"."+String(Date.now()+TTL_S*1000);
  return payload+"."+signDemo(payload);
}
function publicDemoActor(raw:string):Actor|null{
  if(!publicDemoEnabled())return null;
  const parts=raw.split(".");
  if(parts.length!==4||parts[0]!=="demo"||!/^[A-Za-z0-9_-]{43}$/.test(parts[1])||!/^\d{13}$/.test(parts[2])||Number(parts[2])<=Date.now()||!safeEqual(parts[3],signDemo(parts.slice(0,3).join("."))))return null;
  const ctx=makeCtx("public-demo-"+parts[1]);return {id:"public-demo",tenant:ctx.tenant,apiKey:ctx.apiKey,role:"admin"};
}
export const demoBypass = () => process.env.NODE_ENV !== "production" && env().DEMO_MODE && process.env.AUTH_MODE === "local-demo";
export function normalizeEmail(email: string) { return email.trim().toLowerCase(); }
function validPassword(password: string) {
  if (password.length < 12 || Buffer.byteLength(password) > 72) throw new AuthError(400, "Password must be at least 12 characters and at most 72 UTF-8 bytes");
}
function token() { return randomBytes(32).toString("base64url"); }

export async function provisionUser(email: string, password: string, role: Role, apiKey?: string) {
  email = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new AuthError(400,"Invalid email");
  validPassword(password);
  const ctx = makeCtx(apiKey);
  const id = randomUUID();
  const hash = await bcrypt.hash(password, 12);
  await withDbClient(async client => {
    await client.query("BEGIN");
    try {
      await q("INSERT INTO auth_tenants(tenant,tms_key_enc) VALUES($1,$2) ON CONFLICT DO NOTHING",[ctx.tenant,encrypt(ctx.apiKey)]);
      await q("INSERT INTO auth_users(id,tenant,email,password_hash,role) VALUES($1,$2,$3,$4,$5)",[id,ctx.tenant,email,hash,role]);
      await audit(ctx.tenant,"provisioning","auth.user.created",{userId:id,role});
      await client.query("COMMIT");
    } catch(e) { await client.query("ROLLBACK"); throw e; }
  });
  return {id,tenant:ctx.tenant};
}

async function throttle(bucket: string, limit: number) {
  const [row]=await q<{hits:number}>(`INSERT INTO auth_attempts(bucket,interval_start,hits)
    VALUES($1,date_trunc('hour',now())+floor(extract(minute from now())/15)*interval '15 minutes',1)
    ON CONFLICT(bucket,interval_start) DO UPDATE SET hits=auth_attempts.hits+1 RETURNING hits`,[sha256(bucket)]);
  if(row.hits>limit) throw new AuthError(429,"Too many attempts; try again later");
}

export async function login(email: string, password: string) {
  if (Buffer.byteLength(password)>72) throw new AuthError(401,"Invalid credentials");
  const normalized=normalizeEmail(email);
  await throttle("login-global",200);
  await throttle("login:"+normalized,8);
  const [user]=await q<{id:string;tenant:string;password_hash:string;enabled:boolean}>(
    "SELECT id,tenant,password_hash,enabled FROM auth_users WHERE email=$1",[normalized]);
  const ok=await bcrypt.compare(password,user?.password_hash??DUMMY_HASH);
  if(!user || !ok || !user.enabled) {
    if(user) await audit(user.tenant,"auth","auth.login.failed",{userId:user.id});
    throw new AuthError(401,"Invalid credentials");
  }
  const raw=token();
  await q("INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+make_interval(secs=>$3))",[sha256(raw),user.id,TTL_S]);
  await audit(user.tenant,user.id,"auth.login.succeeded");
  return raw;
}
export function getToken(req: Request) {
  return req.headers.get("cookie")?.split(";").map(v=>v.trim()).find(v=>v.startsWith(SESSION_COOKIE+"="))?.slice(SESSION_COOKIE.length+1);
}
export async function authenticate(raw?: string): Promise<Actor | null> {
  if(raw?.startsWith("demo."))return publicDemoActor(raw);
  if(!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  const [r]=await q<{id:string;tenant:string;role:Role;tms_key_enc:string}>(`SELECT u.id,u.tenant,u.role,t.tms_key_enc FROM auth_sessions s
    JOIN auth_users u ON u.id=s.user_id JOIN auth_tenants t ON t.tenant=u.tenant
    WHERE s.token_hash=$1 AND s.expires_at>now() AND u.enabled`,[sha256(raw)]);
  if(!r) return null;
  const apiKey=decrypt(r.tms_key_enc);
  // Do not silently let an old tenant select a newly configured TMS tenant.
  if(makeCtx(apiKey).tenant!==r.tenant) return null;
  return {id:r.id,tenant:r.tenant,role:r.role,apiKey};
}
export async function logout(raw?:string) {
  if(raw) await q("DELETE FROM auth_sessions WHERE token_hash=$1",[sha256(raw)]);
}
export function sessionCookie(raw: string, clear=false) {
  return `${SESSION_COOKIE}=${raw}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear?0:TTL_S}${process.env.NODE_ENV==="production"?"; Secure":""}`;
}
export function checkOrigin(req:Request) {
  if(["GET","HEAD","OPTIONS"].includes(req.method)) return;
  const origin=req.headers.get("origin");
  // Authenticated browser mutations require an exact configured origin.
  const target=env().APP_URL || (process.env.NODE_ENV!=="production"?new URL(req.url).origin:"");
  try { if(!origin || !target || new URL(origin).origin!==new URL(target).origin) throw new Error(); }
  catch { throw new AuthError(403,"Invalid request origin"); }
}
export async function authorize(req:Request, adminOnly=false) {
  if(demoBypass()) return null;
  checkOrigin(req);
  const a=await authenticate(getToken(req));
  if(!a) throw new AuthError(401,"Authentication required");
  if((adminOnly && a.role!=="admin") || (!["GET","HEAD"].includes(req.method) && a.role==="viewer")) throw new AuthError(403,"Insufficient permissions");
  return a;
}

/** Administrator CLI issues a short-lived single-use secret; no passwords or tokens in logs. */
export async function issueReset(email:string) {
  const [u]=await q<{id:string;tenant:string}>("SELECT id,tenant FROM auth_users WHERE email=$1 AND enabled",[normalizeEmail(email)]);
  if(!u) throw new AuthError(404,"User not found");
  const raw=token();
  await withDbClient(async client=>{
    await client.query("BEGIN");
    try {
      await q("DELETE FROM auth_reset_tokens WHERE user_id=$1",[u.id]);
      await q("INSERT INTO auth_reset_tokens(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '15 minutes')",[sha256(raw),u.id]);
      await audit(u.tenant,"provisioning","auth.reset.issued",{userId:u.id});
      await client.query("COMMIT");
    } catch(e){await client.query("ROLLBACK");throw e;}
  });
  return raw;
}
export async function resetPassword(raw:string,password:string) {
  validPassword(password);
  await throttle("reset-global",100);
  if(!/^[A-Za-z0-9_-]{43}$/.test(raw)) throw new AuthError(400,"Invalid or expired reset");
  const hash=await bcrypt.hash(password,12);
  await withDbClient(async client=>{
    await client.query("BEGIN");
    try {
      const [row]=await q<{user_id:string}>("DELETE FROM auth_reset_tokens WHERE token_hash=$1 AND expires_at>now() RETURNING user_id",[sha256(raw)]);
      if(!row) throw new AuthError(400,"Invalid or expired reset");
      const [u]=await q<{tenant:string}>("UPDATE auth_users SET password_hash=$2 WHERE id=$1 RETURNING tenant",[row.user_id,hash]);
      await q("DELETE FROM auth_reset_tokens WHERE user_id=$1",[row.user_id]);
      await q("DELETE FROM auth_sessions WHERE user_id=$1",[row.user_id]);
      await audit(u.tenant,row.user_id,"auth.password.reset");
      await client.query("COMMIT");
    }catch(e){await client.query("ROLLBACK");throw e;}
  });
}
