"use client";
import { useEffect, useRef } from "react";
import { Bubble, Empty } from "./ui";

export type Conv = {
  conversation: { id: string; awb: string; mode: string; status: string; language: string; outcome: Record<string, unknown> | null; deskProposal?: { kind:string; payload:Record<string,string>; confirmed:boolean; messageId:string } | null };
  shipment: { customer_name: string; brand: string; reason_code: string };
  messages: { id: string; role: string; text: string; created_at: string }[];
};

export default function Thread({ messages }: { messages: Conv["messages"] }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [messages.length]);
  return (
    <div ref={box} className="h-[55vh] space-y-2 overflow-y-auto bg-[#F1E9DB] p-3">
      {messages.length ? messages.map((m) => <Bubble key={m.id} m={m} />) : <Empty>No messages yet.</Empty>}
    </div>
  );
}
