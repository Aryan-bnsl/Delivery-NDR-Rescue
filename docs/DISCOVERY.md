# M1 — Discovery note
## Problem and solution
Failed deliveries cause expensive returns and manual work. The NDR desk needs fast
multilingual engagement and a trustworthy path from customer intent to TMS updates.
The solution combines event polling and webhook hints, contextual conversation state,
a policy-validated action outbox and operator console. Communication remains simulated
until a real client-authorized messaging provider is integrated.

## Design
- TMS poller: 50-item pages, resumable cursor, attempt-scoped cases, 28 requests/min/key,
  backoff and stable write keys.
- Conversation: deterministic STOP/confirmation boundaries, multilingual entity analysis,
  local first-turn classifier and optional structured LLM intent proposals. Calendar,
  pincode and explicit confirmation validation protect writes. Unresolved cases go to operators.
- Operations: searchable shipments, timelines, manual proposal/confirmation, audit logs,
  decision evidence, analytics.
- PostgreSQL stores durable state, consent, outbox and encrypted evaluation credentials.

## Measurement and constraints
Targets: contact within 30 minutes, RTO <24%, reattempt success >70%, median resolution
<2h and cost per rescue <₹10. Measure actual outcomes after approved real messaging and
delivery event integration. Current metrics are simulator messages, accepted bookings,
confirmed RTO and estimated cost. Seed backlog cannot be guaranteed to satisfy 30 minutes
at 30 TMS requests/minute; prioritize oldest cases and measure capacity.
The provided 2,000 NDRs and 300 conversations do not contain final delivery labels;
evaluate action, entity and safety correctness rather than inventing a success probability.

## Rollout and risks
Verify isolated sandbox schemas and safe writebacks; run regression, holdouts and failure
injection; deploy with approved authentication; review native-language templates and
privacy retention; pilot with authorized customer transport. Key risks: unknown language,
shared/changed contact identity, flaky API, delayed jobs, small dataset and provisional
evaluation contract. Mitigate via safe abstention, locks, audit logs, credential isolation,
validation, idempotency, manual reconciliation and transparent limitations.
