# Delivery NDR Rescue — engineering checkpoint
**27 December 2026 • Pre-deployment, not production-certified**

## Status
Estimated ~85% of locally implementable engineering and ~70% of full verified
readiness (judgment, not a measured competition score). This is a checkpoint of
the existing application, not a replacement project. No production data or
opt-out records were deleted; no real WhatsApp/SMS messages were sent.

| Area | Current state | Remaining gate |
|---|---|---|
| LLM | OpenAI-compatible structured JSON + Anthropic classification tool, Zod validation, bounded retries/timeouts, contextual classification, ambiguity/negation gates, audited model decisions, deterministic final authority. | Actual provider credentials/private inference endpoint; run independent holdout and measure accuracy, costs, latency. Local model download timed out; no live inference claim. |
| WhatsApp/SMS | Real Twilio API adapter, verified signature SDK, inbound encrypted inbox, outbound outbox, callback statuses, consent, STOP/human gating, templates, deduplication, uncertain-send handling, admin UI. | Provider credentials, sender and approved WhatsApp templates, actual sandbox test, queue recovery/concurrency review, real callback verification and consent process. No outbound sends yet. |
| Official evaluation | Verified exact contract in signed-in India AI Open portal; both endpoints match exact documented success response keys. Local tests passed with mock TMS. Legacy contract optional. Added live contract read-back script. | Latest live test blocked by environment network policy, organizer hidden evaluator not run. Previous phase verified five write classes with isolated TMS sandbox; repeat newest exact routes with real sandbox. |
| Enterprise security | bcrypt user provisioning, hashed session tokens, roles, scoped TMS tenant, login throttle, password reset, CSRF, headers, durable audit, erasure preview/commit and tombstones. Tests include isolation and anonymization. | Production browser smoke, remaining queue and privacy audit, backups/restore, actual tenant DB at-rest encryption/TLS, retention/consent policy review. Public-demo browser flow needs end-to-end verification. |
| GitHub/Vercel | Accounts connected: GitHub Aryan-bnsl; Vercel aryan-bnsls-projects (Hobby). CI and scheduled tick configuration included. | Fresh public repo, sanitized publication export, push, hosted PostgreSQL/migrations, production env config, deploy, verify incognito demo and evaluation. No repo push or deployment performed. |

## Verified evidence
- Latest Vitest run: **64 passed, 0 failed, 3 test files**, 19.57s.
- Latest lint exit 0, TypeScript exit 0, production Next.js build exit 0.
- Latest live-contract script applied migrations 001–007 in a fresh test database;
  outbound TMS request was then blocked by network policy. Not a passed live test.
- Prior phase, separate isolated TMS runs: 50-item pagination, valid/invalid pin,
  reattempt, address update, RTO, opt-out, prepaid read-back (prepaid_pending).
  Several early runs saw rate limits and the prepaid assertion was corrected to
  documented observed state; final success logged in prior verification report.
- No production account credentials were written into project files.
- New source build passed but new authenticated production UI was not browser-smoked.
- Previous sample and holdout performance reports are historical; latest provider
  live evaluation has not run. Do not report 100% hidden-test accuracy.

## Actual competition contract
Source: signed-in India AI Open Round 2, Forward Deployed Engineer / Build,
"Dellivery NDR Rescue: save failed deliveries on WhatsApp", project brief on
https://placement.acciojob.com/aiopen/ (verified visually, 27 December).
Organizer explicitly requires public GitHub repository created after brief unlock,
README and ARCHITECTURE, and live URL accessible through 31 Jan. It specifies a
web WhatsApp-style chat or Telegram/Twilio sandbox, so real carrier delivery is
not necessary for the original competition's channel requirement.

- POST /api/eval/conversations body {awb,tms_api_key}; exactly
  {conversation_id,messages:[{text}]}.
- POST /api/eval/conversations/{id}/messages body {text}; exactly
  {messages:[{text}]} for this turn, after handling TMS write-back.
- No bearer follow-up header or success status number specified. Use official-v1
  with EVAL_REQUIRE_KEY=false. A secret random conversation ID is the capability.
- The local legacy-v1 option returns previous richer shape and is not contest mode.
- Organizer checks actual TMS state, including write response-loss scenarios.

## Key changed files
- Migrations db/migrations/005_enterprise.sql, 006_messaging.sql, 007_eval_replay.sql.
- Auth: src/lib/auth.ts, actor.ts, tenant.ts, http.ts, crypto.ts, proxy.ts;
  src/app/api/auth/*; src/app/login/*, reset/page.tsx; scripts/auth-user.ts.
- LLM: src/lib/agent/llm.ts, engine.ts, learned fallback retained.
- Communications: src/lib/messaging/{provider,config,links,worker,webhook}.ts,
  src/app/api/messaging/route.ts, src/app/api/webhooks/twilio/*,
  src/components/messaging-panel.tsx, repo.ts, desk.ts, jobs.ts, API cron.
- Exact evaluator: src/lib/eval.ts and src/app/api/eval/conversations/*,
  scripts/eval-live-contract.ts, TMS client and tenant context; optional replay.
- Retention: src/lib/privacy.ts and src/app/api/privacy/route.ts.
- UI, settings, dashboard/metrics, auth nav, health endpoint, config and docs.
- Tests: tests/production.test.ts, tests/unit.test.ts, vitest.config.mts,
  original integration.test.ts retained. bcryptjs and twilio dependencies.

## Secrets / configuration (not supplied or configured for live deployment)
Use ignored .env locally and Vercel environment variable UI.
- DATABASE_URL (hosted PostgreSQL, session-affinity connection, encrypted at rest)
- APP_SECRET (random >=32 chars; stable; not in Git), APP_URL, CRON_SECRET, WEBHOOK_SECRET
- TMS_TENANT_ID and TMS_API_KEY (isolated real sandbox, not the previous test secret).
  Eval accepts judge key at runtime; set EVAL_TMS_MODE=sandbox.
- LLM_PROVIDER, LLM_MODEL, LLM_API_KEY, LLM_BASE_URL and LLM_PRIVATE_ENDPOINT if controlled.
  Never send real customer text to third-party logs. Synthetic cloud tests are opt-in.
- MESSAGING_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, sender numbers,
  approved opening/reminder ContentSid. MESSAGING_SEND_ENABLED=false until sandbox
  verified and explicit consent/configuration permits use.
- RETENTION_DAYS remains 0 until reviewed. No credentials in this archive.

## Resume in next session (highest priority)
1. Extract the latest ZIP. Use it as the existing codebase. Run npm ci; Docker
   Compose for local PostgreSQL; cp .env.example .env and db:migrate; keep demo mode
   available. Before migrating any existing database, back it up; no destructive reset.
2. Correct remaining reliability concerns: audit STOP webhook insertion+suppression
   atomically, queued agent sends on human takeover, actual send timing for reminders,
   explicit reconciliation for uncertain provider submissions, authorization and
   retention across customer-linked shipments. No real send until approved.
3. Re-run all 64+ tests, lint/typecheck/build, then authenticated UI and signed
   public-demo browser smoke. Exercise provider queue without any actual messages.
4. Live TMS: configure isolated sandbox credentials; run LIVE_VERIFY_CONFIRM=true
   npm run eval:live-contract. Verify real TMS readback and official wire format.
   Run original pilot/holdout tests independently of the training data. Configure
   and run live LLM inference evaluation with synthetic holdout; do not claim live
   model behavior before actual calls.
5. Connect/provision Twilio sandbox, send only approved test recipient messages;
   configure inbound/status callbacks at /api/webhooks/twilio/inbound and /status.
6. Prepare publication-safe copy: original private pilot datasets and any customer
   information remain in private ZIP; use sanitized/synthetic public seed and
   supply private dataset import instructions. Review all source and full history
   for secrets. Make a NEW public GitHub repo under Aryan-bnsl (required by organizer)
   after confirming safe publication. No mutations yet.
7. Import repo on connected Vercel Hobby, configure existing/free PostgreSQL
   without billing changes, migrate via direct/session connection, set env vars.
   Public competition deployment: DEMO_MODE=true, AUTH_MODE=public-demo,
   APP_SECRET random, official eval flag on and EVAL_TMS_MODE=sandbox.
   Verify health, incognito isolated demo, exact two evaluate endpoints against
   real sandbox. Vercel Hobby cron limitations: existing GitHub scheduled tick
   uses APP_URL/CRON_SECRET; best-effort schedule, not 30-minute SLA proof.
8. Share verified public repo and READY live URL only once those outcomes are
   observed; no submission until user verifies and can explain the code.

**Current deployment URLs:** none. Actual accounts are connected, but the
NDR project is not yet published. Do not mistake another account project for NDR.

## Publication update
Public repository created at https://github.com/Aryan-bnsl/Delivery-NDR-Rescue. The public seed is synthetic; original evaluation materials remain private. Deployment status must be verified separately.
