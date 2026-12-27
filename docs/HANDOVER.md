# Engineering handover — 27 December 2026

Public repository: https://github.com/Aryan-bnsl/Delivery-NDR-Rescue
Production URL: https://delivery-ndr-rescue-one.vercel.app
No real customer messages, paid plan changes, destructive migrations or
production-record deletions were performed.

## Implemented and verified
- PostgreSQL Neon connected over sensitive runtime variables; eight migrations
  applied on the live hosted database. Earlier production demo opened as an
  isolated signed visitor, health returned HTTP 200, and 250 synthetic
  shipments synced. No personal login needed. Latest deployment verification
  is recorded separately in the final handover.
- Manual proposal fix: exact saved payload and proposal-message ID, same
  conversation, affirmative English/Hindi/Hinglish; repeated yes is safe.
  NO/ambiguity, free-form operator replies, release and STOP invalidate approval.
  Human takeover never auto-executes a write. Console opens the exact simulator
  thread and enables Apply only for a persisted confirmed proposal.
- Regression suite: 70/70 tests, 3 files against disposable PostgreSQL;
  includes confirmation, cross-shipment isolation, STOP, duplicates,
  official evaluator with mock transport, auth/tenant isolation, privacy,
  provider signatures and validation. See final handover for lint/build/CI.
- Auth: bcrypt accounts, hashed sessions, role/tenant scope, rate limits,
  reset codes, secure cookies, CSRF and security headers. Privacy: tombstones,
  consent retention, preview and commit anonymization, sensitive-field
  redaction, encryption of evaluator keys and inbound/outbox payloads.
- Actual organizer contract verified in signed-in India AI Open Round 2 FDE
  Build portal; success response keys documented in README and API.md.
  Latest evaluator route tests use mock TMS. Earlier real isolated sandbox
  write/readback passed all five action classes and pagination (see historical
  verification report). Latest actual contract test blocked by network policy.

## Remaining gates (not claimed working)
- Live LLM: OpenAI-compatible/Anthropic adapters with schema validation,
  timeouts and retries; provider configured in production; runtime authentication not yet verified. Public classifier trained on 64
  independent synthetic phrases, no independent accuracy estimate. Securely
  configure an authorized provider or controlled private endpoint and run
  inference holdout; no customer text may be sent to public third-party logs.
- Twilio: code and controlled webhook/transport tests; sandbox SID format/authentication not yet verified, approved sender/template,
  recipient consent and explicit send approval needed.
  No real messaging verified. Keep MESSAGING_SEND_ENABLED=false until then.
- TMS: organizer's exact contract implemented, hidden evaluator not run;
  live newest route/remote webhook verification requires isolated authorized
  sandbox connectivity. Demo uses mock, evaluation uses judge-supplied key.
- Infrastructure: CI workflow passed, manual scheduler tick authenticated and passed; provider diagnostic was unsuccessful. See final verification report.
  Confirm hosting TLS/encryption, backup and restoration, retention policy,
  queue recovery and independent security review before operational rollout.
  No claim of legal compliance or production certification.

## Setup and deployment
See README and .env.example. Use sensitive Vercel settings, production-only
DATABASE_URL and DATABASE_URL_UNPOOLED, APP_URL, APP_SECRET, CRON_SECRET,
WEBHOOK_SECRET. AUTH_MODE=public-demo, DEMO_MODE=true; EVAL_API_ENABLED=true,
EVAL_CONTRACT=official-v1, EVAL_TMS_MODE=sandbox, EVAL_REQUIRE_KEY=false.
Production uses LLM_PROVIDER=openai and MESSAGING_PROVIDER=twilio,
MESSAGING_SEND_ENABLED=false,
RETENTION_DAYS=0. Never replace existing DB credentials or opt-outs casually.
Use the direct Neon URL for session advisory locks; the production build
runs additive migrations before next build. Back up first.

### Scheduler and bounded live verification update
GitHub YAML now uses a block script with scoped secrets and concurrency,
strict response validation, and an optional manual provider diagnostic.
The eighth migration adds a durable daily cloud-request budget. The manual
diagnostic tests a fixed synthetic LLM turn and read-only Twilio account
authentication without any outbound messages. Twilio sender syntax alone
does not prove sandbox delivery. Runtime provider results must be recorded
from actual workflow evidence separately.

### Final verified diagnostic (27 December 2026)
GitHub CI for code commit 9c44eeb completed successfully (run 52137257727),
deployment was READY and health 200. Manual workflow run 52137642040:
authenticated scheduler step succeeded; provider diagnostic failed as intended
for invalid/unverified configuration. OpenAI returned HTTP 429; Twilio SID
format invalid, token present, sender syntax valid, sending disabled.
Correct the SID and investigate the provider quota/rate rejection in the
authorized dashboards; no values in source or logs. No live inference or
Twilio delivery success claimed.
