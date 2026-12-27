# Architecture
~~~
Browser dashboard / shipments / simulator / desk / analytics / intelligence / settings
                     | protected Next.js API routes | gated eval routes
                     v
   Conversation state machine -> deterministic consent, validation and confirmation
                 |         optional local structured LLM / offline learned classifier
                 v
   Customer-specific PostgreSQL advisory lock
                 |
  confirmed proposal -> guarded outbox -> rate-limited, retrying TMS client -> sandbox/mock
                 |
  audit trail / case status / decision evidence / metrics
Cron + webhook hints -> polling -> simulator outreach / reminders / reconciliation
~~~

## Responsibilities and invariants
- Repository: tenant/AWB storage, normalized contact identity, legacy consent preservation
  and session advisory locks serialize conversation starts, customer turns, desk operations,
  reminders and retries per customer. Outbound insertion checks stored consent centrally.
- TMS: fixed documented endpoints; shipment detail enriched from filtered NDR feed when
  necessary, 28/min real sliding-window rate limit and stable idempotency keys. Mock
  modifications and synthetic IDs persist in DB; no network calls in demo mode.
- Agent: explicit STOP before other logic, including takeover and terminal states; local
  consent durable even when remote STOP fails, no final post-STOP reply. Model-only
  possible opt-out is locally suppressed for review, not a model-authorized remote write.
- Desk: human mode, exact proposal followed by explicit customer affirmative, then
  application of identical payload. Unrelated operator message invalidates proposal.
- Outbox: unique attempt/action key (address additionally payload hash as prior design);
  ambiguous requests retry same key/payload; new attempt or STOP triggers reconciliation.
  A TMS accepted booking is not a delivered shipment.
- Polling: 50 records/page, resumable cursor, serialization. Outreach per shipment attempt.
  Stale conversation cannot write to a newer attempt. Unresolved cases escalate.
- Intelligence: learned classifier advisory scores, reason/state-based recommendation,
  decision evidence and observed booking stats. No fake delivery probability.
- Privacy: phone masking, audit/timeline redaction, encrypted eval keys using APP_SECRET,
  local-inference-only real customer messages.

## Production hardening still needed
Use direct/session-pooled Postgres; transaction pooling breaks session locks.
Production shared Basic auth and optional read-only role are not full SSO or individual
RBAC/session management. Require TLS, encryption at rest, staff identities, retention,
credential rotation, alerts, network egress controls and approved messaging adapter before
a real rollout. Evaluation key proof can be toggled for judge compatibility; official
response schema absent. Secret URL webhook authentication matches published registration
contract; provider signature headers are unspecified. Actual reception requires public URL.
Rate limits and scheduler delay cap achievable SLA; simulator contacts are not actual
customer deliveries.

## Engineering checkpoint additions (27 Dec 2026)
- Authentication: bcrypt, hashed DB sessions, origin checking, per-account login throttling, role and tenant context. Admin users provisioned via CLI; reset codes are single use, expire, and revoke prior sessions.
- Real communication: verified Twilio form webhook -> encrypted inbox -> conversation policy -> outbox -> provider REST -> signed delivery callback. Contact lock, STOP suppression and human takeover remain authority. A provider timeout is uncertain, not an instruction to resend. Existing simulator does not use this outbox.
- AI: OpenAI structured JSON and Anthropic classification tool adapter, local schema validation and bounded retries; model cannot authorize writes. Third-party cloud mode permits explicitly synthetic text only; private endpoint mode is operator-controlled.
- Evaluation: exact official-v1 response adapter; legacy-v1 optional. Judge keys can use real sandbox transport independently of synthetic demo mode. Optional Idempotency-Key replay cache, encrypted at rest.
- Privacy: explicit terminal-case anonymization, retention preview/commit, tombstones to prevent reimport and persistent STOP hashes. No retention deletion was run against operational records. Database-at-rest encryption and backup/restore must be configured and checked on hosting.
- Deployment: health route checks schema migration 007. CI + scheduled tick already present. GitHub and Vercel connections verified, no project deployment made.
