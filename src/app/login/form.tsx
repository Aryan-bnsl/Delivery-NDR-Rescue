"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
export default function Login({demo}:{demo:boolean}) {
  const router=useRouter();
  const [error,setError]=useState(""); const [busy,setBusy]=useState(false);
  return <section className="card mx-auto mt-12 max-w-md space-y-4">
    <h1 className="text-2xl font-bold">Sign in to NDR Rescue</h1>
    <p>Use your authorized operations or administrator account.</p>
    <form className="space-y-3" onSubmit={async e=>{
      e.preventDefault(); setError(""); setBusy(true);
      const data=new FormData(e.currentTarget);
      try {const res=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:data.get("email"),password:data.get("password")})});
        if(!res.ok) throw new Error((await res.json()).error??"Unable to sign in");
        router.replace("/");router.refresh();
      } catch(e){setError((e as Error).message);} finally{setBusy(false);}
    }}>
      <label className="block">Email<input name="email" type="email" required autoComplete="username" className="w-full rounded border p-2"/></label>
      <label className="block">Password<input name="password" type="password" required autoComplete="current-password" className="w-full rounded border p-2"/></label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button disabled={busy} className="btn-primary w-full">{busy?"Signing in…":"Sign in"}</button>
    </form>{demo && <div className="border-t pt-3"><button className="btn w-full" disabled={busy} onClick={async()=>{setBusy(true);try{const r=await fetch("/api/auth/demo",{method:"POST"});if(!r.ok)throw Error((await r.json()).error);router.replace("/");router.refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>Open isolated synthetic demo</button><p className="text-xs text-slate-500 mt-2">No customer messages or actual shipments are changed.</p></div>}<Link href="/reset" className="text-sm underline">Use an administrator-issued reset code</Link>
  </section>;
}
