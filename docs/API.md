# API

## Desk (individual session, role and tenant authorization)
| Method and path | Use |
|---|---|
| GET `/api/metrics`, `/api/audit` | KPIs, audit log and agent status |
| GET `/api/shipments?q&reason&language&outcome&page` | List |
| GET `/api/shipments/{awb}` | Detail and timeline |
| GET, POST `/api/conversations` | List, start `{awb}` |
| GET `/api/conversations/{id}` | History |
| POST `/api/conversations/{id}/messages` | Simulate customer `{text}` |
| POST `/api/conversations/{id}/actions` | `takeover, release, send, propose, resolve, remind, close` |
| POST `/api/admin` | `sync, outreach, jobs, sandbox, webhook` |

## System
`GET /api/cron/tick` with `Authorization: Bearer CRON_SECRET`.
`POST /api/webhooks/tms?secret=WEBHOOK_SECRET` (body must contain `awb`; shipment is re-read from the TMS).

## TMS endpoints used
As in the TMS docs page. Note: webhook registration is `POST /v1/webhooks {"url"}`, not `/v1/webhooks/{url}`.

## Updated safeguards
- Message requests max 1,000 characters; bounded request bodies.
- Evaluation rate limit: 90 requests/min per hashed TMS credential.
  EVAL_REQUIRE_KEY=true requires Authorization: Bearer <tms_api_key> on message calls.
  Disable only for organizer UUID-capability compatibility; gate access during judging.
- Desk propose uses the same kind/payload as resolve. Takeover required. The proposal is
  recorded in simulated chat; customer must reply explicit YES in that same conversation. Repeated affirmative
  turns are harmless; NO, ambiguity, free-form operator messages or release invalidate consent. Resolve must match exact proposal payload. No post-STOP output.
- GET /api/intelligence provides recommendations, decision evidence and prediction
  availability. Recommendations are not authorization.
- Sandbox payment-mode becomes prepaid_pending. Payment completion not implied.
  Live shipment detail omits contact/NDR metadata: use filtered feed or cached NDR.
- Webhook uses documented URL registration with secret query string. Published API does
  not describe signature headers.

## Authoritative correction (27 Dec 2026)
The authenticated AccioJob India AI Open FDE Build portal explicitly provides
the following wire response contracts (legacy-v1 is available only for older clients).

`POST /api/eval/conversations`: body `{"awb":"…","tms_api_key":"…"}`;
success response `{"conversation_id":"…","messages":[{"text":"…"}]}`.

`POST /api/eval/conversations/{id}/messages`: body `{"text":"…"}`;
success response `{"messages":[{"text":"…"}]}` (current agent replies only).
No separate bearer header is documented on follow-up. Empty replies return
`{"messages":[]}`. Official success status numbers and error schemas are not
specified; we use 201/200 and ordinary HTTP errors. Enable with EVAL_API_ENABLED,
EVAL_CONTRACT=official-v1, EVAL_REQUIRE_KEY=false, EVAL_TMS_MODE=sandbox.
Do not enable live TMS against non-sandbox accounts for contest evaluation.
