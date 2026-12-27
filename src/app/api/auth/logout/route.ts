import { handle } from "@/lib/http";
import { checkOrigin, getToken, logout, sessionCookie } from "@/lib/auth";
export const POST=handle(async req=>{
  checkOrigin(req); await logout(getToken(req));
  return Response.json({ok:true},{headers:{"Set-Cookie":sessionCookie("",true)}});
});
