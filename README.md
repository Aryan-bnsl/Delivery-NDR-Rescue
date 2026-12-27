# Delivery NDR Rescue

Recover failed deliveries through multilingual customer conversations, safe
reattempt and address resolution, human escalation, and TMS write-back.
Next.js, TypeScript, PostgreSQL, Zod, bcrypt and React/Recharts.

**Public competition demo:** https://delivery-ndr-rescue-one.vercel.app
Use **Open isolated synthetic demo** on the sign-in page; no shared password.
Sync the NDR feed, then open Shipments, Customer Chat, Human Operations,
Analytics and Decision Intelligence. All demo messages and writes are simulated;
no real customer is contacted. For a manual reattempt, take over a conversation,
propose a date/slot, open the linked simulator, reply YES, return to the desk
and apply the saved proposal. NO or STOP prevents applying it.

## Local setup

Node.js 22.13+ and PostgreSQL 16+ (Docker Compose or local instance).
```bash
npm ci
docker compose up -d
cp .env.example .env
npm run db:migrate
npm run dev
```
Open http://localhost:3000. Local demo uses synthetic data and enables the
development-only local-demo auth mode. Sync up to 250 events per click.
Never run migrations on an operational DB without a backup. Migrations 001–008
are additive and existing opt-outs remain intact.

## Configuration

See [.env.example](.env.example) for every variable; never commit .env.
Set DATABASE_URL (direct/session-affinity PostgreSQL), DATABASE_URL_UNPOOLED
for hosted Neon where available, APP_URL, stable random APP_SECRET,
CRON_SECRET and WEBHOOK_SECRET in hosting secrets. Production public demo:
AUTH_MODE=public-demo, DEMO_MODE=true. For staff operation configure
AUTH_MODE=required (neither demo bypass mode), disable demo, supply an isolated
TMS sandbox tenant and provision individual accounts securely via CLI:
```bash
read -rsp 'New password: ' P; echo
printf '%s' "$P" | PROVISION_EMAIL=operator@example.test PROVISION_ROLE=admin npm run auth:user -- create
unset P
```
Configure secure environment values before running the CLI. Never share login
credentials in public documentation.

## Evaluation API and TMS

Verified from the signed-in India AI Open Round 2 specification:
- POST /api/eval/conversations body `{"awb":"…","tms_api_key":"…"}`, response
  `{"conversation_id":"…","messages":[{"text":"…"}]}`.
- POST /api/eval/conversations/{id}/messages body `{"text":"…"}`, response
  `{"messages":[{"text":"…"}]}` after processing the turn and any TMS write-back.

Set EVAL_API_ENABLED=true, EVAL_CONTRACT=official-v1, EVAL_TMS_MODE=sandbox,
EVAL_REQUIRE_KEY=false (no extra authorization header is documented).
TMS documentation: https://d2fx6o52qv8n2b.cloudfront.net/
Use an isolated sandbox for live verification; see [API](docs/API.md).
Never use operational shipments for testing.

## AI and messaging

Default AI: local supervised intent classifier trained on independently authored
synthetic phrases, plus deterministic business rules. No independently verified
accuracy is claimed. Live provider diagnostics must pass before live inference is claimed. Optional structured OpenAI-compatible
or Anthropic provider with validation, retries, timeouts and safe fallback.
Cloud inference is restricted to explicitly synthetic input; private endpoints
require operator control. Configure LLM_PROVIDER, LLM_MODEL, LLM_BASE_URL and
LLM_API_KEY securely; see [AI](docs/AI.md).
Twilio adapter implements WhatsApp/SMS, signature verification, templates,
delivery callbacks and guarded outbox. Messaging remains disabled without
authorized sandbox credentials and consent. Simulator is always available.

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run build
```
Integration tests require TEST_DATABASE_URL pointing to a disposable DB.
Never point this at production. See [handover](docs/HANDOVER.md) for results
and limitations and [architecture](ARCHITECTURE.md) for data flow.
The public repository excludes private pilot data, private model artifacts,
credentials, and build outputs. Historical pilot results are not proof of
public-model or hidden evaluation accuracy.

## Scheduler and controlled provider verification

GitHub Actions `ndr-tick` uses encrypted repository secrets APP_URL and
CRON_SECRET; the latter must match the sensitive production Vercel setting.
It runs on a five-minute request schedule (GitHub may delay jobs).
The workflow supports manual execution, with an optional integration check
that classifies one fixed synthetic message and performs a read-only Twilio
account lookup. It does not send messages. Provider failure is reported with safe categories and HTTP status only, rather
than claimed as success; secrets and provider error bodies are never printed. Real WhatsApp delivery requires an opted-in sandbox
recipient and explicit approval. LLM cloud attempts (including retries) are
limited across visitors by a persistent UTC-day request budget (default 20,
configurable with LLM_MAX_DAILY_REQUESTS; 0 disables). The configured model
must also have an authorized account quota. No external customer data should
be entered in the public simulator.

## Competition release evidence — 27 December 2026

- 70 automated regression tests passed against disposable PostgreSQL; ESLint,
  TypeScript, production build and GitHub CI passed. Public production health,
  250 synthetic shipment sync, customer-specific STOP and explicitly confirmed
  reattempt were verified. No actual delivery-success rate is claimed.
- Authenticated scheduler manual run passed. OpenAI configuration reached the
  provider but received HTTP 429 (rate/quota rejection); live structured
  inference remains unverified. GPT-6 Luna supports Chat Completions and
  structured outputs per official OpenAI model documentation. Twilio account
  SID format failed runtime validation; sender syntax only passed. Outbound
  sending remains disabled. No actual message was sent.
- Official evaluation success schemas were verified against the organizer's
  documentation and contract-tested with mock TMS transport. Current live
  judge sandbox/hidden evaluator results and independent accuracy are pending.
- Evidence: [CI](https://github.com/Aryan-bnsl/Delivery-NDR-Rescue/actions/runs/52137257727);
  [authenticated scheduler and provider check](https://github.com/Aryan-bnsl/Delivery-NDR-Rescue/actions/runs/52137642040).

### AI usage disclosure

The initial project was developed with Claude (as provided by the project
owner). ChatGPT assisted with subsequent engineering audit, code changes,
regression tests, documentation and deployment. Runtime intent classification
uses a supervised synthetic-trained model and optional LLM adapter; deterministic
consent, validation and confirmation rules retain final authority. No hidden-set
accuracy, live LLM success or real messaging delivery claim is made. The applicant
must review the organizer's declaration and confirm their own contribution.
