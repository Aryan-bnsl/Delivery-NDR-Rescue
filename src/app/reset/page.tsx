"use client";
import { useState } from "react";
import Link from "next/link";
export default function Reset() {
  const [status,setStatus]=useState("");
  return <section className="card mx-auto mt-12 max-w-md space-y-4">
    <h1 className="text-xl font-bold">Reset password</h1>
    <p>Request a one-time code from your administrator through a secure channel.</p>
    <form className="space-y-3" onSubmit={async e=>{
      e.preventDefault(); const data=new FormData(e.currentTarget);
      try{const r=await fetch("/api/auth/reset",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:data.get("token"),password:data.get("password")})}); const b=await r.json();
      setStatus(r.ok?"Password changed. Sign in with your new password.":b.error);}catch{setStatus("Request failed");}
    }}>
      <label className="block">Reset code<input name="token" type="password" required autoComplete="off" className="w-full rounded border p-2"/></label>
      <label className="block">New password<input name="password" type="password" minLength={12} maxLength={72} required autoComplete="new-password" className="w-full rounded border p-2"/></label>
      {status && <p role="status">{status}</p>}<button className="btn-primary">Reset password</button>
    </form><Link href="/login" className="underline">Back to sign in</Link>
  </section>;
}
