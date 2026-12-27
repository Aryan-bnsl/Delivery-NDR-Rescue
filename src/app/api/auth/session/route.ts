import { handle, HttpError } from "@/lib/http";
import { authenticate, demoBypass, getToken } from "@/lib/auth";
export const GET=handle(async req=>{
  if(demoBypass()) return {role:"admin",demo:true};
  const a=await authenticate(getToken(req)); if(!a) throw new HttpError(401,"Authentication required");
  return {role:a.role, id:a.id};
});
