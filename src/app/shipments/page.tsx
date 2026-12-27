"use client";
import Link from "next/link";
import { useState } from "react";
import { api, Badge, Empty, ErrorBox, label, Loading, useApi, when } from "@/components/ui";

type Row = { awb: string; customer_name: string; reason_code: string; language: string | null; cod_amount: string; status: string; last_communication_at: string | null; recovery_outcome: string | null };
const REASONS = ["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"];

export default function Shipments() {
  const [f, setF] = useState({ q: "", reason: "", language: "", outcome: "", page: 1 });
  const url = `/api/shipments?${new URLSearchParams({ ...f, page: String(f.page) })}`;
  const { data, error, loading, reload } = useApi<{ rows: Row[]; total: number; pageSize: number }>(url);
  const [sb, setSb] = useState({ reason_code: REASONS[0], language: "hinglish", customer_name: "Test Customer" });
  const [msg, setMsg] = useState({ ok: "", error: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v, page: 1 }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ awb: string | null }>("/api/admin", { type: "sandbox", ...sb });
      setMsg({ ok: r.awb ? `Created test NDR ${r.awb}` : "Created. It appears after the next sync.", error: "" });
      reload();
    } catch (err) {
      setMsg({ ok: "", error: (err as Error).message });
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <header className="page-heading"><div><h1>Shipment intelligence</h1><p>Search NDR records, check recovery status and create synthetic tests.</p></div></header>
      <details className="card">
        <summary className="cursor-pointer text-sm font-semibold">Create a sandbox test NDR</summary>
        <form onSubmit={create} className="mt-3 flex flex-wrap gap-2">
          <select aria-label="Reason" className="field" value={sb.reason_code} onChange={(e) => setSb({ ...sb, reason_code: e.target.value })}>{REASONS.map((r) => <option key={r} value={r}>{label(r)}</option>)}</select>
          <select aria-label="Language" className="field" value={sb.language} onChange={(e) => setSb({ ...sb, language: e.target.value })}>{["en", "hi", "hinglish", "ta"].map((r) => <option key={r}>{r}</option>)}</select>
          <input aria-label="Customer name" className="field" value={sb.customer_name} onChange={(e) => setSb({ ...sb, customer_name: e.target.value })} required minLength={2} />
          <button className="btn-primary" disabled={busy}>Create</button>
        </form>
        {msg.ok && <p className="mt-2 text-sm text-emerald-700">{msg.ok}</p>}
        <ErrorBox message={msg.error} />
      </details>
      <div className="flex flex-wrap gap-2">
        <input className="field w-64" placeholder="Search AWB or customer" value={f.q} onChange={(e) => set("q", e.target.value)} />
        <select aria-label="Filter reason" className="field" value={f.reason} onChange={(e) => set("reason", e.target.value)}><option value="">All reasons</option>{REASONS.map((r) => <option key={r} value={r}>{label(r)}</option>)}</select>
        <select aria-label="Filter language" className="field" value={f.language} onChange={(e) => set("language", e.target.value)}><option value="">All languages</option>{["en", "hi", "hinglish", "ta", "not set"].map((r) => <option key={r}>{r}</option>)}</select>
        <select aria-label="Filter outcome" className="field" value={f.outcome} onChange={(e) => set("outcome", e.target.value)}><option value="">All outcomes</option><option value="none">none yet</option>{["reattempt", "address_update", "prepaid", "rto", "opt_out"].map((r) => <option key={r} value={r}>{label(r)}</option>)}</select>
      </div>
      <ErrorBox message={error} />
      <div className="card overflow-x-auto p-0">
        {loading ? <Loading /> : !data?.rows.length ? <Empty>No shipments match. Sync the NDR feed from the dashboard.</Empty> : (
          <table className="w-full">
            <thead className="border-b border-slate-200"><tr>{["AWB", "Customer", "Failure reason", "Language", "COD", "Status", "Last message", "Outcome"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r) => (
                <tr key={r.awb} className="hover:bg-slate-50">
                  <td className="td"><Link className="font-medium text-emerald-700 underline" href={`/shipments/${r.awb}`}>{r.awb}</Link></td>
                  <td className="td">{r.customer_name}</td><td className="td">{label(r.reason_code)}</td><td className="td">{r.language ?? "not set"}</td>
                  <td className="td">₹{Number(r.cod_amount ?? 0)}</td><td className="td"><Badge value={r.status} /></td>
                  <td className="td">{when(r.last_communication_at)}</td><td className="td"><Badge value={r.recovery_outcome} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <button className="btn" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>Previous</button>
        <span>Page {f.page} of {pages} · {data?.total ?? 0} shipments</span>
        <button className="btn" disabled={f.page >= pages} onClick={() => setF({ ...f, page: f.page + 1 })}>Next</button>
      </div>
    </div>
  );
}
