"use client";
import Link from "next/link";
import { useState } from "react";
import DistChart from "@/components/dist-chart";
import { api, Empty, ErrorBox, label, Loading, useApi, when } from "@/components/ui";

type M = {
  total: number; contacted: number; deliveredContacts:number; providerSent:number; messagingIssues:number; rescued: number; rto: number; rescueRate: number; avgResolutionMinutes: number | null; medianResolutionMinutes: number | null; costPerRescue: number | null;
  reasons: { name: string; value: number }[]; languages: { name: string; value: number }[];
  recent: { id: string; awb: string | null; actor: string; action: string; created_at: string }[];
};
const LANG: Record<string, string> = { en: "English", hi: "Hindi", ta: "Tamil", hinglish: "Hinglish" };

export default function Dashboard() {
  const { data, error, loading, reload } = useApi<M>("/api/metrics", 15000);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ ok: "", error: "" });

  async function run(type: "sync" | "outreach" | "jobs") {
    setBusy(type);
    setNote({ ok: "", error: "" });
    try {
      const r = await api<Record<string, unknown>>("/api/admin", { type });
      const ok = type === "sync" ? `Synced ${r.synced} shipments${r.nextPage ? `. Press again for page ${r.nextPage}.` : ". Feed complete."}`
        : type === "outreach" ? `Started ${r.started} simulated conversations.` : "Reminders and pending writes processed.";
      setNote({ ok, error: "" });
      reload();
    } catch (e) {
      setNote({ ok: "", error: (e as Error).message });
    }
    setBusy("");
  }

  const cards: [string, string, string?][] = data ? [
    ["NDR shipments", String(data.total)],
    ["Simulated contacts", String(data.contacted), "Web chat / evaluation"],
    ["Provider-delivered contacts",String(data.deliveredContacts),"Confirmed delivery callbacks"],
    ["Rescue booked", String(data.rescued), "accepted by TMS, not yet delivered"],
    ["RTO confirmed", String(data.rto)],
    ["Rescue rate", `${data.rescueRate.toFixed(1)}%`, "of contacted"],
    ["Avg resolution", data.avgResolutionMinutes == null ? "–" : `${data.avgResolutionMinutes.toFixed(1)} min`],
    ["Median resolution", data.medianResolutionMinutes == null ? "–" : `${data.medianResolutionMinutes.toFixed(1)} min`, "target < 120 min"],
    ["Cost per rescue", data.costPerRescue == null ? "–" : `₹${data.costPerRescue.toFixed(2)}`, "estimate"],
  ] : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="page-heading"><div><p className="eyebrow">Operations overview</p><h1>Executive dashboard</h1><p>Monitor recovery bookings, unresolved NDRs and operational activity.</p></div></div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={!!busy} onClick={() => run("sync")}>{busy === "sync" ? "Syncing…" : "Sync NDR feed"}</button>
          <button className="btn-primary" disabled={!!busy} onClick={() => run("outreach")}>{busy === "outreach" ? "Sending…" : "Simulate next 10"}</button>
          <button className="btn" disabled={!!busy} onClick={() => run("jobs")}>Run reminders</button>
        </div>
      </div>
      <ErrorBox message={error || note.error} />
      {note.ok && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{note.ok}</div>}
      {loading && <Loading />}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map(([k, v, hint]) => (
              <div key={k} className="card">
                <div className="text-xs font-medium text-slate-500">{k}</div>
                <div className="kpi-value">{v}</div>
                {hint && <div className="text-xs text-slate-400">{hint}</div>}
              </div>
            ))}
          </div>
          {data.total === 0 ? <div className="card"><Empty>No shipments yet. Press “Sync NDR feed”.</Empty></div> : (
            <div className="grid gap-4 xl:grid-cols-2">
              <div className="card"><h2 className="mb-2 font-semibold">Failure reasons</h2><DistChart data={data.reasons.map((r) => ({ ...r, name: label(r.name) }))} /></div>
              <div className="card"><h2 className="mb-2 font-semibold">Preferred language</h2><DistChart data={data.languages.map((r) => ({ ...r, name: LANG[r.name] ?? r.name }))} /></div>
            </div>
          )}
          <div className="card">
            <h2 className="mb-2 font-semibold">Recent activity</h2>
            {data.recent.length === 0 ? <Empty>No activity yet.</Empty> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {data.recent.map((e) => (
                  <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span><b>{e.actor}</b> · {e.action} {e.awb && <Link className="text-emerald-700 underline" href={`/shipments/${e.awb}`}>{e.awb}</Link>}</span>
                    <span className="text-slate-400">{when(e.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
