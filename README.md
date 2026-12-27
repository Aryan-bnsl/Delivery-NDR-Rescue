# Delivery NDR Rescue

## Latest engineering checkpoint (27 December 2026)

**Read [HANDOVER.md](docs/HANDOVER.md) first.** It supersedes any prior claims in
the historical documents and records pending production gates. No external
customer messages were sent. The official organizer contract was discovered
in the authenticated India AI Open Round 2 FDE Build statement:
- POST /api/eval/conversations with `{awb,tms_api_key}` returns exactly `{conversation_id,messages:[{text}]}`.
- POST /api/eval/conversations/{id}/messages with `{text}` returns exactly `{messages:[{text}]}`,
  the agent's replies for the current turn after its write-back attempt.
- Use official-v1 (default); legacy-v1 is explicitly for old clients/testing.
- Follow-up bearer is **not** specified by the organizer. Keep EVAL_REQUIRE_KEY=false for judging.
- Use EVAL_TMS_MODE=sandbox for real judge-supplied keys even with DEMO_MODE=true.

The new bcrypt accounts, session cookies, RBAC, isolated public demo, Twilio REST
adapter and signed webhooks are implemented. LLM and messaging credentials are
not configured. Provider transport was tested against controlled responses,
not live inference or carrier delivery. Migrations 005–007 are additive. For
local development use AUTH_MODE=local-demo, DEMO_MODE=true and the example env.
For real login, remove local-demo mode; set APP_URL and strong APP_SECRET, then
provision a user through the secure stdin-based CLI (password not in command line):
```bash
read -rsp 'New password: ' P; echo
printf '%s' "$P" | PROVISION_EMAIL=operator@example.test PROVISION_ROLE=admin npm run auth:user -- create
unset P
```
Set a real database URL in hosting secrets and run db:migrate once after backing
up the database. For an HTTPS competition deployment, AUTH_MODE=public-demo +
DEMO_MODE=true permits isolated synthetic visitor sessions; the real evaluation
sandbox remains a separate path. Public demo and full production browser flows
still require end-to-end verification. Never publish the raw pilot datasets or
private credentials in the public repository. The older notes below describe
the earlier delivery; where contradictory, the current handover takes precedence.

End-to-end NDR recovery platform with customer simulator, explainable decision support,
human operations, analytics, PostgreSQL consent/outbox storage and sandbox TMS integration.

## What is real and what is not
- **Real implementation:** Next.js/TypeScript, PostgreSQL, structured state machine,
  locally trained intent classifier, optional local/synthetic-only LLM classifier,
  audit logs, safe write-back, real documented sandbox TMS operations.
- **Simulated communication:** no WhatsApp/SMS provider is connected. Every message
  is a simulator record, including when using the live TMS sandbox.
- **Sandbox:** documentation and isolated tenant creation verified. See
  [verification](docs/VERIFICATION.md) for individual results. No existing user tenant
  or database was modified.
- **AI:** local supervised model trained/evaluated on pilot labels; optional LLM needs
  configured inference and has not been live-provider tested. Neither model can grant
  consent. No final-delivery labels, so no rescue-success probability is claimed.
- **Evaluation API:** required paths implemented; exact official response contract was
  not supplied. Existing response shape preserved and documented as provisional.

## Start in demo mode
Requires Node.js 22.13+ and PostgreSQL 16+ (Docker Compose or local database).
~~~bash
npm ci
docker compose up -d
cp .env.example .env
npm run db:migrate
npm run dev
~~~
Open http://localhost:3000. Demo mode is enabled in the example.
Select **Sync NDR feed** twice for 500 events (250 per click); 8 clicks for 2,000.
Create fresh test NDRs in Shipments, open Customer simulator, request a change,
confirm it, then try STOP. Create another customer to demonstrate consent isolation.
In Human Operations, take over, send an exact manual resolution proposal, reply YES
as the customer in the simulator, then apply the confirmed proposal.

Migrations 002–004 preserve original data. Back up an existing DB before migration.
Old generated demo AWBs shared one ambiguous phone; existing opt-outs are retained.
Create fresh customers; never wipe opt-outs. New mock identities and state persist.

## Real sandbox
Documentation: https://d2fx6o52qv8n2b.cloudfront.net/
Obtain your own fresh sandbox tenant:
~~~bash
CREATE_SANDBOX_TENANT=true npm run tms:tenant
~~~
This saves isolated sandbox credentials to ignored, local .env.tms without printing them.
Copy values to the server .env securely; set DEMO_MODE=false. Prefer a separate DB from
demo/testing. npm run smoke checks read operations. The following creates and modifies
fresh synthetic NDRs; use ONLY an isolated sandbox tenant:
~~~bash
LIVE_VERIFY_CONFIRM=true npm run tms:live-verify
~~~
Set strong APP_SECRET and dedicated DATABASE_URL. Script paces requests to respect the
rate limit. Never run against operational shipments. Register the webhook only with
deployed HTTPS APP_URL and WEBHOOK_SECRET; registration is not proof of event reception.

## AI options
Default: deterministic business policy + offline logistic-regression intent classifier.
Optional: trusted local OpenAI-compatible inference endpoint with a multilingual
instruction model. Configure LLM_PROVIDER=openai, LLM_BASE_URL as origin (no /v1),
LLM_MODEL and LLM_API_KEY as appropriate to the local server. For real customer input,
only loopback endpoints are permitted. External provider mode requires DEMO_MODE=true
and LLM_ALLOW_SYNTHETIC_TEXT=true; use synthetic input only. See [AI notes](docs/AI.md)
and [ML report](docs/ML_MODEL_EVALUATION.md).

## Verification
~~~bash
createdb ndr_test
createdb ndr_eval
npm test
npm run lint
npm run typecheck
npm run build
npm run eval
npm run eval -- data/holdout_conversations.jsonl
npm run eval -- data/holdout2_conversations.jsonl
~~~
For Docker-only setups, instead of local createdb use docker compose exec db createdb -U ndr ndr_test and similarly for ndr_eval.
TEST_DATABASE_URL and EVAL_DATABASE_URL select separate test/evaluation databases.
Tests create/remove only their random schema. Evaluator uses mock TMS with isolated
tenant and no operational credentials. Retrain the included model with
python scripts/train_intent.py (Python 3.10+, scikit-learn 1.8.0, NumPy).
Re-run verification after retraining.

## Deployment (GitHub/Vercel)
1. Unzip, inspect source, initialize repository, review .gitignore before committing.
2. Use direct/session-pooled Postgres (not transaction pooling; advisory locks require
   session affinity); run migrations once.
3. Import repo in Vercel with Node 22. Configure server-only variables from .env.example:
   strong ADMIN_PASSWORD, APP_SECRET, CRON_SECRET, WEBHOOK_SECRET, APP_URL, TMS key and
   tenant, DATABASE_URL. Optional distinct read-only VIEWER_PASSWORD. Set DEMO_MODE as
   appropriate. Keep EVAL_API_ENABLED=false outside judging.
4. Configure APP_URL and CRON_SECRET GitHub Actions secrets. CI uses a disposable DB.
   Scheduled jobs are best effort, not a delivery SLA guarantee.
5. Verify the deployed app, authenticated routes, sandbox operations and webhook
   reception. Add approved messaging adapter before real outreach.
No GitHub/Vercel account was authorized for this delivery: deployment remains pending.

## More
[Technical audit](docs/TECHNICAL_AUDIT.md) · [Discovery](docs/DISCOVERY.md) ·
[Architecture](ARCHITECTURE.md) · [API](docs/API.md) · [Evaluation](docs/EVALUATION.md) ·
[Verification](docs/VERIFICATION.md) · [Changes](docs/CHANGES.md)

## Public repository data policy
The 2,000 bundled NDR events are newly anonymized synthetic fixtures, not original pilot customer records. The original pilot conversation corpus and holdout transcripts are excluded; obtain the organizer’s files privately and place them under data/ to reproduce private evaluation or retraining. No actual messaging is enabled by default.
The public offline classifier is trained on 64 independently authored synthetic phrases via `scripts/train_public_model.py`. The private pilot-derived artifact is deliberately not published; private evaluation figures do not apply to this public model. Live LLM requirements are unchanged.
