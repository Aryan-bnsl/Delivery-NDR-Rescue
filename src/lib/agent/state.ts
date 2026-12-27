import type { Slot } from "../dates";
import type { Address } from "./nlu";

export type Action =
  | "reattempt" | "address_update" | "prepaid" | "rto" | "no_reply" | "close_politely"
  | "no_promise" | "redirect" | "opt_out" | "escalate";

export type Outcome = {
  action: Action;
  /** true only after the TMS accepted the write (or no write is needed) */
  confirmed: boolean;
  date?: string;
  day_offset?: number;
  slot?: Slot;
  line1?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
  rejected_pincode?: string;
  reason?: string;
};

export type Pending =
  | { kind: "reattempt"; date?: string; slot?: Slot }
  | { kind: "address"; address: Address & { city?: string }; rejected?: string }
  | { kind: "prepaid" }
  | { kind: "rto"; reason: string };

export type ConvState = { deskProposal?: { kind: string; payload: Record<string,string>; messageId: string }; pending?: Pending; ready?: boolean; unknown?: number };
