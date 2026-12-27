"use client";
import { useCallback, useEffect, useState } from "react";

export async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Fetch with loading/error state and optional polling. Stale responses are dropped. */
export function useApi<T>(url: string | null, pollMs = 0) {
  const [state, setState] = useState<{ url: string | null; data?: T; error?: string }>({ url: null });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!url) return;
    let live = true;
    api<T>(url)
      .then((data) => live && setState({ url, data }))
      .catch((e: Error) => live && setState((s) => ({ url, data: s.url === url ? s.data : undefined, error: e.message })));
    const timer = pollMs ? setTimeout(reload, pollMs) : undefined;
    return () => { live = false; clearTimeout(timer); };
  }, [url, tick, pollMs, reload]);
  const current = state.url === url;
  return { data: current ? state.data : undefined, error: current ? state.error : undefined, loading: Boolean(url) && !current, reload };
}

export const Loading = () => <div role="status" aria-label="Loading" className="space-y-3 p-6"><div className="skeleton h-5 w-1/3"/><div className="skeleton h-4 w-full"/><div className="skeleton h-4 w-2/3"/></div>;
export const Empty = ({ children }: { children: React.ReactNode }) => <div className="p-6 text-center text-sm text-slate-500">{children}</div>;
export const ErrorBox = ({ message }: { message?: string }) =>
  message ? <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{message}</div> : null;

export const label = (v?: string | null) => (v ? v.replaceAll("_", " ").toLowerCase() : "–");
export const when = (v?: string | null) => (v ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "–");
export const Badge = ({ value }: { value?: string | null }) => (
  <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{label(value)}</span>
);

export function Bubble({ m }: { m: { role: string; text: string; created_at?: string } }) {
  if (m.role === "system") return <div className="text-center text-xs text-slate-500">{m.text}</div>;
  const ours = m.role !== "customer";
  return (
    <div className={`flex ${ours ? "justify-start" : "justify-end"}`}>
      <div className={`max-w-[80%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm shadow-sm ${ours ? "bg-white" : "bg-[#E4EBDD]"}`}>
        {m.role === "human" && <div className="text-xs font-semibold text-slate-700">Desk staff</div>}
        {m.text}
        {m.created_at && <div className="mt-1 text-right text-[10px] text-slate-400">{when(m.created_at)}</div>}
      </div>
    </div>
  );
}
