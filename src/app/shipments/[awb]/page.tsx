"use client";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { api, Badge, Bubble, Empty, ErrorBox, label, Loading, useApi, when } from "@/components/ui";

type D = {
  shipment: { awb: string; brand: string; customer_name: string; phone: string; reason_code: string; courier_remark: string; attempt_no: number; attempted_at: string; cod_amount: string; payment_mode: string; status: string; recovery_outcome: string | null; address: Record<string, string> | null };
  events: { id: string; actor: string; action: string; detail: unknown; created_at: string }[];
  messages: { id: string; role: string; text: string; created_at: string }[];
  conversations: { id: string; status: string }[];
  tmsTimeline: {at:string|null;event:string}[]; consentBlocked:boolean; tmsError: string | null;
};

export default function Detail() {
  const { awb } = useParams<{ awb: string }>();
  const { data, error, loading } = useApi<D>(`/api/shipments/${awb}`);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function start() {
    setBusy(true);
    try {
      const r = await api<{ id: string }>("/api/conversations", { awb });
      router.push(`/chat?id=${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  if (loading) return <Loading />;
  if (!data) return <ErrorBox message={error ?? "Not found"} />;
  const s = data.shipment;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold break-all">{s.awb} <Badge value={s.status} /></h1>
        <button className="btn-primary" disabled={busy || data.consentBlocked} onClick={start}>{data.consentBlocked?"Customer opted out":"Start conversation"}</button>
      </div>
      <ErrorBox message={err || (data.tmsError ? `Showing cached data. TMS: ${data.tmsError}` : "")} />
      <div className="card grid gap-3 text-sm sm:grid-cols-3">
        {[["Customer", s.customer_name], ["Phone", s.phone], ["Brand", s.brand], ["Reason", label(s.reason_code)], ["Courier remark", s.courier_remark],
          ["Attempt", `#${s.attempt_no} · ${when(s.attempted_at)}`], ["Payment", `${s.payment_mode} · ₹${Number(s.cod_amount ?? 0)}`], ["Outcome", label(s.recovery_outcome)],
          ["Address", s.address ? Object.values(s.address).filter(Boolean).join(", ") : "–"]].map(([k, v]) => (
          <div key={k}><div className="text-xs text-slate-500">{k}</div><div className="font-medium">{v}</div></div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 font-semibold">Event timeline</h2>
          {data.events.length + data.tmsTimeline.length === 0 && <Empty>No events yet.</Empty>}
          <ol className="space-y-2 border-l-2 border-slate-200 pl-3 text-sm">
            {data.tmsTimeline.map((t, i) => <li key={`t${i}`}><b>TMS</b> · {label(t.event)}<div className="text-xs text-slate-500">{when(t.at)}</div></li>)}
            {data.events.map((e) => <li key={e.id}><div><b>{e.actor}</b> · {e.action}</div><div className="text-xs text-slate-400">{when(e.created_at)}</div></li>)}
          </ol>
        </div>
        <div className="card bg-[#F1E9DB]">
          <h2 className="mb-2 font-semibold">Messages</h2>
          <div className="space-y-2">{data.messages.length ? data.messages.map((m) => <Bubble key={m.id} m={m} />) : <Empty>Not contacted yet.</Empty>}</div>
        </div>
      </div>
    </div>
  );
}
