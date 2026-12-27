import { z } from "zod";
import { body, handle } from "@/lib/http";
import { checkOrigin, resetPassword } from "@/lib/auth";
export const POST=handle(async req=>{
  checkOrigin(req);
  const {token,password}=await body(req,z.object({token:z.string().max(100),password:z.string().max(72)}).strict());
  await resetPassword(token,password);
  return {ok:true};
});
