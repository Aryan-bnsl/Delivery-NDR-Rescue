"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Thread, { type Conv } from "@/components/thread";
import { api, Badge, Empty, ErrorBox, label, Loading, useApi } from "@/components/ui";

const QUICK = ["Kal subah mein aa jao", "Yes, correct", "Cash nahi tha. Online pay kar sakta hoon kya?", "Address galat hai. House 14, 2nd Cross, SBI ATM ke paas, pincode 110016", "Discount do toh le lunga", "नहीं चाहिए, वापस ले जाइए", "ஆம், சரி", "STOP"];

function Chat() {
  const id = useSearchParams().get("id");
  const router = useRouter();
  const { data, error, loading, reload } = useApi<Conv>(id ? `/api/conversations/${id}` : null, 5000);
  const [search, setSearch] = useState("");
  const list = useApi<{ rows: { awb: string; customer_name: string; reason_code: string }[] }>(`/api/shipments?${new URLSearchParams({ q: search, outcome: "none" })}`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr("");
    try { await fn(); reload(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const start = (awb: string) => act(async () => router.push(`/chat?id=${(await api<{ id: string }>("/api/conversations", { awb })).id}`));
  const send = (t: string) => t.trim() && act(async () => { await api(`/api/conversations/${id}/messages`, { text: t }); setText(""); });

  return (
    <div className="space-y-3">
      <header className="page-heading"><div><h1>Customer conversation simulator</h1></div></header>
      <p className="text-sm text-slate-500">You type as the customer. Use fictional text only; a configured model may analyze synthetic messages. No real WhatsApp message is sent.</p>
      <ErrorBox message={err || error} />
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <div className="card space-y-2">
          <input className="field w-full" placeholder="Find shipment" value={search} onChange={(e) => setSearch(e.target.value)} />
          <ul className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto">
            {list.loading && <Loading />}
            {list.data?.rows.length === 0 && <Empty>No open shipments. Sync first.</Empty>}
            {list.data?.rows.map((r) => (
              <li key={r.awb}><button disabled={busy} className="w-full py-2 text-left text-sm hover:bg-slate-50" onClick={() => start(r.awb)}>
                <div className="font-medium">{r.customer_name}</div><div className="text-xs text-slate-500">{r.awb} · {label(r.reason_code)}</div>
              </button></li>
            ))}
          </ul>
        </div>
        <div className="card overflow-hidden p-0">
          {!id ? <Empty>Pick a shipment to start a conversation.</Empty> : loading ? <Loading /> : data && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#5B3927] px-4 py-2 text-white">
                <div><div className="font-semibold">{data.shipment.brand} delivery help</div><div className="text-xs opacity-80">{data.shipment.customer_name} · {data.conversation.awb}</div></div>
                <div className="flex gap-2"><Badge value={data.conversation.status} /><Badge value={data.conversation.mode} /></div>
              </div>
              <Thread messages={data.messages} />
              <div className="space-y-2 border-t p-3">
                <div className="flex gap-1 overflow-x-auto">{QUICK.map((s) => <button key={s} className="btn shrink-0 text-xs" disabled={busy} onClick={() => send(s)}>{s}</button>)}</div>
                <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
                  <input aria-label="Customer message" className="field min-w-0 flex-1" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Type as the customer" />
                  <button className="btn-primary" disabled={busy || !text.trim()}>Send</button>
                  <button type="button" className="btn" disabled={busy} onClick={() => act(async () => {
                    const r = await api<{ action: string }>(`/api/conversations/${id}/actions`, { type: "remind" });
                    if (r.action === "skipped") throw new Error("Reminder not sent: the customer already replied or the chat is closed.");
                  })}>No reply</button>
                </form>
                {data.conversation.outcome && <pre className="overflow-x-auto rounded bg-slate-100 p-2 text-xs">{JSON.stringify(data.conversation.outcome)}</pre>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Loading />}><Chat /></Suspense>;
}
