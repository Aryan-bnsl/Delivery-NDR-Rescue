"use client";
import { useState } from "react";
import { api,useApi,ErrorBox } from "./ui";
type Status={enabled:boolean;outbox:{status:string;provider_status:string;count:number}[];inbound:{status:string;count:number}[]};
export default function MessagingPanel(){
  const {data,error,reload}=useApi<Status>("/api/messaging",20000);
  const [awb,setAwb]=useState(""),[channel,setChannel]=useState("sms"),[evidence,setEvidence]=useState(""),[approved,setApproved]=useState(false),[note,setNote]=useState(""),[busy,setBusy]=useState(false),[err,setErr]=useState("");
  async function run(type:"consent"|"start"|"process"){
    setBusy(true);setNote("");setErr("");
    try{const result=await api<Record<string,unknown>>("/api/messaging",type==="process"?{type}:type==="start"?{type,awb,channel}:{type,awb,channel,evidence,confirmed:approved});
      setNote(type==="consent"?"Consent evidence recorded.":type==="start"?"Conversation queued. No delivery claimed yet.":JSON.stringify(result));reload();
    }catch(e){setErr((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="card space-y-3"><h2>Provider messaging</h2><ErrorBox message={err||error}/>{note&&<p role="status" className="text-sm">{note}</p>}
    <p><b>Status:</b> {data?.enabled?"Configured and enabled (delivery verification required)":"Disabled — no provider sends"}</p>
    {!!data?.outbox.length&&<ul className="text-sm">{data.outbox.map((r,i)=><li key={i}>{r.status} / {r.provider_status||"no callback"}: {r.count}</li>)}</ul>}
    {!!data?.inbound.length&&<ul className="text-sm">{data.inbound.map(r=><li key={r.status}>Inbound {r.status}: {r.count}</li>)}</ul>}
    {data?.enabled&&<div className="space-y-3 border-t pt-3">
      <label className="block text-sm">Shipment AWB<input className="w-full rounded border p-2" value={awb} onChange={e=>setAwb(e.target.value)}/></label>
      <label className="block text-sm">Channel<select className="rounded border p-2" value={channel} onChange={e=>setChannel(e.target.value)}><option value="sms">SMS</option><option value="whatsapp">WhatsApp</option></select></label>
      <label className="block text-sm">Verified consent record reference<input className="w-full rounded border p-2" value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder="Consent reference (no personal information)"/></label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> I verified documented customer consent for this channel.</label>
      <div className="flex gap-2 flex-wrap"><button className="btn" disabled={busy||!approved||!awb||!evidence} onClick={()=>run("consent")}>Record consent</button><button className="btn-primary" disabled={busy||!awb||!approved} onClick={()=>run("start")}>Queue approved outreach</button><button className="btn" disabled={busy} onClick={()=>run("process")}>Process queue</button></div>
    </div>}
  </section>;
}
