import { q } from "@/lib/db";
export const dynamic="force-dynamic";
export async function GET(){
  try{await q("SELECT 1 FROM schema_migrations WHERE name='007_eval_replay.sql'").then(rows=>{if(!rows.length)throw Error();});
    return Response.json({status:"ready"},{headers:{"Cache-Control":"no-store"}});
  }catch{return Response.json({status:"unavailable"},{status:503,headers:{"Cache-Control":"no-store"}});}
}
