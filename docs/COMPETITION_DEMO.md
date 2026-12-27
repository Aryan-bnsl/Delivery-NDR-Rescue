# Suggested 5-minute product demonstration
**Problem (30s):** Failed delivery is costly. NDR Rescue helps desk operators recover
a delivery, but a booking without consent is a real operational risk.

**Start with executive dashboard (30s):** Sync the seed feed (500 records via two
clicks, or 2,000 via eight). Show reason/language distributions and estimated costs.
Say explicitly that simulated contact is not actual WhatsApp delivery.

**Show a safe rescue (60s):** Create a fresh NDR; open customer simulator; request a
new delivery date/slot or online payment; show no write before customer YES;
confirm, show the timeline and action log. For payment, distinguish conversion accepted
and payment pending. Try another confirmation; show no duplicate booking.

**Consent test (45s):** Create A and B as two new demo customers. Start A, type STOP,
observe no outbound message; new conversation for A rejected. Start B successfully.
Show durable consent and audit evidence. Don't clear old opt-outs.

**Human desk (45s):** On fresh case request human help; take over. Send exact
structured proposal, simulate explicit YES, Apply confirmed. Show audit log;
explain that the model cannot authorize a write.

**Decision intelligence and evidence (45s):** Show priority queue, rationale, decision
logs and expected messaging cost. Explain supervised classifier plus optional
structured LLM; explicitly distinguish training-template accuracy from holdout
accuracy. Show evaluation matrices and real sandbox write/readback evidence.

**Close (30s):** Real TMS integration verified on isolated tenant; production customer
channel and latest end-to-end official judge sandbox verification remains an external gate. Pilot goals
need observed delivery states and customer-channel events. Propose measuring SLA,
RTO rate, reattempt success, cost and real resolution time after controlled deployment.
