import { provisionUser, issueReset } from "../src/lib/auth";
import { closeDb } from "../src/lib/db";
import type { Role } from "../src/lib/actor";
import { readFileSync, writeFileSync } from "node:fs";

async function main(){
  const email=process.env.PROVISION_EMAIL??"";
  const mode=process.argv[2];
  if(mode==="create"){
    const role=(process.env.PROVISION_ROLE||"operations") as Role;
    if(!["admin","operations","viewer"].includes(role)) throw Error("Invalid role");
    // Read through a protected file or stdin; never persist credentials in the repository.
    if(process.stdin.isTTY) throw Error("Pipe password from a secure prompt/file; do not pass it as an argument");
    const password=readFileSync(0,"utf8").replace(/\r?\n$/,"");
    await provisionUser(email,password,role,process.env.PROVISION_TMS_KEY||undefined);
    console.log("Account created");
  }else if(mode==="reset"){
    const dest=process.env.RESET_TOKEN_FILE;
    if(!dest) throw Error("Set RESET_TOKEN_FILE to a private file outside the repository");
    const raw=await issueReset(email);
    writeFileSync(dest,raw,{mode:0o600,flag:"wx"});
    console.log("Reset code saved to private file; expires in 15 minutes");
  }else throw Error("Use create or reset");
}
main().catch(e=>{console.error("Account command failed:",e.name);process.exitCode=1;}).finally(closeDb);
