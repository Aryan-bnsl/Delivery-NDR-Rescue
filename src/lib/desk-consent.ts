import { listMessages, type Conversation } from "./repo";
import { isYes } from "./agent/nlu";
import { lastProposalSent } from "./messaging/links";

/** A strict, conversation-scoped consent chain; retries of the same affirmative turn
 * are harmless, but any intervening non-affirmative turn invalidates consent. */
export async function deskConsent(c: Conversation) {
  const proposal = c.state.deskProposal;
  if (!proposal || c.mode !== "human" || !["awaiting_confirmation","customer_confirmed"].includes(c.status)) return null;
  const messages = await listMessages(c.id);
  const index = messages.findIndex(m => m.id === proposal.messageId && m.role === "human");
  if (index < 0) return null;
  const subsequent = messages.slice(index + 1);
  const confirmed = subsequent.length > 0 && subsequent.every(m => m.role === "customer" && isYes(m.text)) && await lastProposalSent(c, proposal.messageId);
  return { ...proposal, confirmed };
}
