"use client";
import Link from "next/link";
import { useState } from "react";
import Thread, { type Conv } from "@/components/thread";
import { api, Badge, Empty, ErrorBox, label, Loading, useApi, when } from "@/components/ui";

type Row = { id: string; awb: string; customer_name: string; status: string; mode: string; language: string; last_message: string; updated_at: string };
type Audit = {
  rows: { id: string; awb: string | null; actor: string; action: string; detail: unknown; created_at: string }[];
  agent: { mode: string; llm: string; evalApi: boolean; pending_writes: number; escalated: number; human: number; last_sync: string | null };
};
const STATUSES = ["awaiting_customer", "awaiting_confirmation", "customer_confirmed", "completed", "escalated", "pending_tms", "closed"];
const FIELDS: Record<string, string[]> = { reattempt: ["date", "slot", "note"], address: ["line1", "landmark", "city", "pincode"], "payment-mode": [], rto: ["reason"] };

export default function Console() {
  const [f, setF] = useState({ q: "", status: "", mode: "", language: "" });
  const list = useApi<{ rows: Row[] }>(`/api/conversations?${new URLSearchParams(f)}`, 5000);
  const audit = useApi<Audit>("/api/audit", 10000);
  const [id, setId] = useState<string | null>(null);
  const conv = useApi<Conv>(id ? `/api/conversations/${id}` : null, 4000);
  const [text, setText] = useState("");
  const [kind, setKind] = useState("reattempt");
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: "", error: "" });

  async function act(body: object, ok: string) {
    setBusy(true);
    try {
      await api(`/api/conversations/${id}/actions`, body);
      setMsg({ ok, error: "" });
      setText("");
      conv.reload(); list.reload(); audit.reload();
    } catch (e) { setMsg({ ok: "", error: (e as Error).message }); }
    setBusy(false);
  }
  async function webhook() {
    try { await api("/api/admin", { type: "webhook" }); setMsg({ ok: "Webhook registered.", error: "" }); }
    catch (e) { setMsg({ ok: "", error: (e as Error).message }); }
  }
  const payload = () => kind === "payment-mode" ? { mode: "prepaid" }
    : kind === "reattempt" ? { date: form.date ?? "", slot: form.slot ?? "morning", note: form.note ?? "Booked by desk" }
    : Object.fromEntries(FIELDS[kind].map((k) => [k, form[k] ?? ""]));
  const a = audit.data?.agent;
  const c = conv.data?.conversation;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="page-heading"><h1>Human operations console</h1></div>
        <button className="btn" onClick={webhook}>Register TMS webhook</button>
      </div>
      {a && (
        <div className="card flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span><b>Agent:</b> {a.mode} · {a.llm}</span><span><b>Escalated:</b> {a.escalated}</span><span><b>Under human control:</b> {a.human}</span>
          <span><b>Unconfirmed TMS writes:</b> {a.pending_writes}</span><span><b>Last sync:</b> {when(a.last_sync)}</span><span><b>Eval API:</b> {a.evalApi ? "on" : "off"}</span>
        </div>
      )}
      <ErrorBox message={msg.error || list.error || audit.error || conv.error} />
      {msg.ok && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg.ok}</div>}
      <div className="flex flex-wrap gap-2">
        <input className="field" placeholder="Search AWB or name" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select aria-label="Status" className="field" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
        <select aria-label="Mode" className="field" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="">Agent and human</option><option value="agent">agent</option><option value="human">human</option></select>
        <select aria-label="Language" className="field" value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })}><option value="">All languages</option>{["en", "hi", "hinglish", "ta"].map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="card max-h-[75vh] overflow-y-auto p-0">
          {list.loading ? <Loading /> : !list.data?.rows.length ? <Empty>No conversations.</Empty> : list.data.rows.map((r) => (
            <button key={r.id} onClick={() => { setId(r.id); setForm({}); setKind("reattempt"); setMsg({ ok: "", error: "" }); }} className={`block w-full border-b border-slate-100 p-3 text-left ${id === r.id ? "bg-emerald-50" : "hover:bg-slate-50"}`}>
              <div className="flex justify-between gap-2 text-sm font-medium"><span>{r.customer_name}</span><Badge value={r.status} /></div>
              <div className="text-xs text-slate-500 break-all">{r.awb} · {r.language} · {r.mode}</div>
              <div className="truncate text-xs text-slate-400">{r.last_message}</div>
            </button>
          ))}
        </div>
        <div className="card overflow-hidden p-0">
          {!id ? <Empty>Select a conversation.</Empty> : !conv.data || !c ? <Loading /> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
                <Link className="font-semibold text-emerald-700 underline" href={`/shipments/${c.awb}`}>{c.awb}</Link>
                <div className="flex gap-2">
                  {c.mode === "agent" ? <button className="btn-primary" disabled={busy} onClick={() => act({ type: "takeover" }, "You now control this chat.")}>Take over</button>
                    : <button className="btn" disabled={busy} onClick={() => act({ type: "release" }, "Returned to the agent.")}>Return to agent</button>}
                  <button className="btn" disabled={busy} onClick={() => act({ type: "close" }, "Closed.")}>Close</button>
                </div>
              </div>
              <Thread messages={conv.data.messages} />
              {c.mode === "human" && <Link className="block px-3 py-2 text-sm underline" href={`/chat?id=${c.id}`}>Open this exact conversation in the customer simulator</Link>}
              {c.deskProposal && <div className="px-3 py-2 text-sm">
                <b>{c.deskProposal.confirmed ? "Customer confirmed — ready to apply" : "Waiting for explicit customer confirmation"}</b>
                <p>{c.deskProposal.kind}: {Object.entries(c.deskProposal.payload).map(([k,v])=>`${k}: ${v}`).join(" · ")}</p>
              </div>}
              <div className="space-y-3 border-t p-3">
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); act({ type: "send", text }, "Sent."); }}>
                  <input aria-label="Reply" className="field min-w-0 flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder={c.mode === "human" ? "Reply to customer" : "Take over to reply"} disabled={c.mode !== "human"} />
                  <button className="btn-primary" disabled={busy || c.mode !== "human" || !text.trim()}>Send</button>
                </form>
                <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); act({ type: "propose", kind, payload: payload() }, "Proposal sent. Open the same conversation in the customer simulator; wait for YES before applying."); }}>
                  <b className="text-sm">Manual resolution</b>
                  <select aria-label="Resolution" className="field" value={kind} onChange={(e) => { setKind(e.target.value); setForm({}); }}><option value="reattempt">Re-attempt</option><option value="address">Fix address</option><option value="payment-mode">Switch to prepaid</option><option value="rto">Return to origin</option></select>
                  {FIELDS[kind].map((k) => k === "slot" ? (
                    <select key={k} aria-label="slot" className="field" value={form.slot ?? "morning"} onChange={(e) => setForm({ ...form, slot: e.target.value })}>{["morning", "afternoon", "evening"].map((s) => <option key={s}>{s}</option>)}</select>
                  ) : <input key={k} aria-label={k} placeholder={k} type={k === "date" ? "date" : "text"} className="field" value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} required={k !== "note"} />)}
                  <button className="btn" disabled={busy || c.mode !== "human"}>Send proposal</button>
                  <button type="button" className="btn-primary" disabled={busy || c.mode !== "human" || !c.deskProposal?.confirmed} onClick={() => { if (c.deskProposal?.confirmed) act({type:"resolve",kind:c.deskProposal.kind,payload:c.deskProposal.payload}, "Confirmed and written to TMS."); }}>Apply confirmed</button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="card overflow-x-auto p-0">
        <h2 className="p-3 font-semibold">Action audit log</h2>
        {!audit.data?.rows.length ? <Empty>No actions yet.</Empty> : (
          <div className="max-h-96 overflow-y-auto"><table className="w-full"><thead><tr>{["Time","Actor","Action","Shipment","Evidence"].map(h=><th className="th" key={h}>{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
            {audit.data.rows.map((r) => <tr key={r.id}><td className="td text-slate-400">{when(r.created_at)}</td><td className="td">{r.actor}</td><td className="td">{r.action}</td><td className="td">{r.awb}</td><td className="td max-w-sm whitespace-normal break-all font-mono text-xs">{JSON.stringify(r.detail)}</td></tr>)}
          </tbody></table></div>
        )}
      </div>
    </div>
  );
}
