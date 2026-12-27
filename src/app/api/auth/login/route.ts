import { z } from "zod";
import { body, handle } from "@/lib/http";
import { checkOrigin, login, sessionCookie } from "@/lib/auth";
export const POST=handle(async req=>{
  checkOrigin(req);
  const data=await body(req,z.object({email:z.email().max(254),password:z.string().min(1).max(72)}).strict());
  const token=await login(data.email,data.password);
  return Response.json({ok:true},{headers:{"Set-Cookie":sessionCookie(token)}});
});
