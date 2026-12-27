# Technical audit — before changes (27 December 2026)

## Scope and evidence
Inspected the supplied project archive, README, architecture, API/AI/evaluation notes,
all application modules/routes, migrations, tests, scripts, configuration, and the supplied
pilot pack (client brief, kickoff transcript, 2,000 NDRs and 300 labelled conversations).
Dataset copies match the pilot pack byte-for-byte. No existing database was accessed.
The sandbox's public documentation was reachable; it documents request bodies but not
the evaluation response or all TMS response schemas.

## Prioritized findings
| Severity | Finding / evidence | Planned treatment |
|---|---|---|
| Critical | Every new mock NDR has phone 9000000000; opt-outs use tenant + phone hash. | Unique stable synthetic customer identity; preserve legacy consent records. |
| Critical | STOP sends a final agent message; simultaneous chat/desk/reminders across one contact can race. | Serialize contact operations, suppress all outgoing messages after STOP; local consent survives TMS failure. |
| Critical | Desk resolve accepts arbitrary payload without verified customer confirmation or takeover. | Require an exact proposal and subsequent customer affirmative response; enforce takeover and STOP. |
| High | LLM opt-out path converts null to undefined; escalation/clarification can continue; unsafe PII heuristic; rules-first misses novel intent. | Strict model output, safe contextual classification, consent first, no model authorization, local-only mode for real PII. |
| High | Retry recalculates key using latest attempt and can send after opt-out; no terminal reconciliation state. | Retain original key/payload, reject changed attempt/contact status, serialize retries. |
| High | Date parser permits invalid ISO calendar dates; ambiguous mixed requests may choose one action. | Validate actual date; clarify ambiguity; never authorize from LLM. |
| High | Evaluation message endpoint uses UUID as bearer capability; no abuse protection, enabled by default in example. | Explicit enable flag, optional key proof in production, input bounds; document contract uncertainty. |
| High | Demo/new NDRs and mock state are process memory; old demo records may fail after restart; no real customer transport. | Unique demo AWB; cached demo identity fallback, label simulated activity; document persistence and messaging gaps. |
| High | Address validation in caller, not central write; mock pincode response has no city. | Central validation; check serviceability and avoid inferred address changes. |
| High | Cron can overlap, outreach repeatedly considers opted-out records; fixed batches don't guarantee 30-min SLA. | Exclude suppressed cases, serialize polling and surface SLA as simulated, document capacity. |
| Medium | Shipment detail fetches TMS twice; raw timeline may expose PII; API logs arbitrary exceptions. | Single fetch/parse, redact timeline, generic error logging. |
| Medium | Production demo auth bypass; malformed Basic/origin can throw; credentials encryption uses dev fallback. | Fail closed in production, guard auth parsing; env guidance. |
| Medium | Tests drop public schema; smoke script can mistake stale response for success; eval safety check only runs if STOP reply exists. | Dedicated isolated test DB guard, precise smoke, improve eval checks. |
| Medium | Dashboard bookings and messages are not deliveries or actual outreach; averages lack median/SLA. | Label estimates and add median and confirmed RTO rate. |
| Medium | New attempt not represented in outreach uniqueness; synced stale shipment may overwrite local context. | Document one-conversation-per-shipment limitation; guard stale retries. |
| Medium | Sensitive phone/address/transcripts stored plaintext; single shared admin password, no RBAC or retention. | Minimize exposure now; production hardening remains (encryption/retention/RBAC). |
| Medium | No CI test pipeline except cron; external integration and gold evaluation unverified. | Automated regression tests and reproducible setup; separate live from mock evidence. |

## Existing strengths
Parameterized SQL, tenant-scoped data, encrypted eval credentials, Zod validation,
DB-backed rate limiter (28/min/key), stable idempotency keys, durable outbox, explicit agent
confirmation state, multilingual templates, documented simulation caveats and prior evaluation
limitations. Preserve these foundations. No third-party messaging integration exists.

## Contract limitations
The original pack provides TMS base URL, endpoint shape and behavioural rules; it does
not specify the evaluator's precise response JSON. Keep backward-compatible existing
request/response shape and explicitly mark it provisional pending organizer documentation.
