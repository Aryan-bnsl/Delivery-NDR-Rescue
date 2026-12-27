import { handle } from "@/lib/http";
import { checkOrigin,createPublicDemo,sessionCookie } from "@/lib/auth";
export const POST=handle(async req=>{
  checkOrigin(req);
  return Response.json({ok:true},{headers:{"Set-Cookie":sessionCookie(await createPublicDemo())}});
});
