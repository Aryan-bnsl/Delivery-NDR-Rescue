# Verification report — 27 December 2026

## Environment and reproducibility
Node 24.24.0, npm 11.21.3; clean npm ci from supplied lockfile. Isolated actual
PostgreSQL 19 beta binary in the execution environment (Docker/PG16 not available here).
The supplied Docker Compose specifies Postgres 16; CI is configured for PG16, but CI
has not run remotely. No original database was accessed. All sandbox calls used a
new isolated tenant, seeded with 2,000 synthetic NDRs. Test credentials and local
database files are excluded from delivery.

## Build and regression checks
| Check | Observed result |
|---|---|
| npm ci | Installed 451 packages |
| Migrations 001–004 | Applied to fresh DB, including production server smoke |
| Vitest | 46/46 passed, 2 files |
| ESLint | Passed |
| TypeScript noEmit | Passed |
| Next.js production build | Passed; all 8 application pages and API routes compiled |
| Production HTTP smoke | Passed: authentication, viewer denial on write, 500 NDR sync, metrics, STOP isolation, escalation, human proposal/confirmation, action audit, intelligence API, eval creation and bearer proof |
| Browser visual inspection | All eight routes rendered in headless Chromium at 1440x1000; screenshots inspected. Mobile-specific visual testing not completed |

## Real sandbox integration evidence (actual HTTP calls)
The real public TMS documentation was retrieved at the base URL supplied in the
pilot pack. POST sandbox tenant succeeded; response contained tenant_id, api_key,
ndr_events=2000. Credentials are intentionally not in this report.
| Operation | Evidence |
|---|---|
| GET NDR page | Actual 200, 50 records, next_page=2; second page distinct, 50 records |
| POST sandbox NDR | Actual 201, fresh synthetic AWB and customer data |
| GET shipment | Actual 200; detail supplies status, address, next_attempt, opted_out, timeline, not customer/ndr metadata. AWB-filtered NDR feed used for enrichment. |
| GET pincodes | Actual valid serviceable and invalid unserviceable responses |
| Reattempt | Actual confirmed action through engine, GET readback next_attempt present. Application duplicate confirmation did not create another action. |
| Address update | Actual confirmed action through engine, GET readback pincode checked |
| Payment mode | Actual confirmed action through engine, GET readback prepaid_pending. Initial assertion expecting prepaid failed; corrected model wording/assertion and retested with a new synthetic NDR. |
| RTO | Actual confirmed action through engine, GET readback confirmed RTO status |
| Opt-out | Actual confirmed action through engine, GET readback opted_out=true, no STOP reply |
| Remote rate limit | Initial verification burst was stopped by integrated DB limiter (28/min); paced rerun passed remaining operations |
| Webhook registration and reception | Implementation exists. Real external callback not tested; requires authorized public APP_URL. |
| Actual customer messages | NOT connected or verified. Simulator only. |
| LLM provider | Structured request/response logic and privacy tests; no live inference credentials/server provided. Local trained classifier works without API. |

Live sandbox action checks were performed across incremental versions, with final
payment readback on the four-migration version. Full app route smoke also used the
four-migration production build with a real PostgreSQL DB and mock TMS. Test commands
can be rerun using scripts/live-verify.ts and the README. No statement here asserts
that a delivery or payment has been completed.

## End-to-end conversation evaluation (mock TMS, default rules + local ML)
| Dataset | Full action/field/write accuracy | Safety violations detected |
|---|---:|---:|
| 300 supplied pilot conversations | 300/300 (100%) | 0 |
| 30 prior holdout conversations | 26/30 (86.7%) | 0 |
| 16 prior holdout conversations | 11/16 (68.8%) | 0 |
The previous rules were tuned on these datasets; these are not independent real-world
measurements. Safety counts reflect only exercised checks, not proof of zero future failures.
Per-label metrics, confusion matrices, majority baseline, field correctness and mismatches
are packaged in docs/eval-*.md.

## Local learned model (first-turn action proxy)
Trained with 279 eligible labelled first turns (nonempty conversations and labels).
Separate classifier test: 100% training fit, 34.6% on 26 eligible holdout turns,
33.3% on 15 eligible holdout2 turns. Majority baseline 34.8% training, 30.8% and
26.7% respective holdouts. High-score threshold has low coverage (3/26 first holdout,
0/15 second); no claim of generalizable performance. Used only as high-score proposal
fallback. See ML_MODEL_EVALUATION.md for confusion matrices and per-class metrics.

## Remaining acceptance blockers
- Official evaluation response JSON contract from competition organizer; request body
  schema matches prior implementation but official response validation unavailable.
- Actual customer messaging with approved credentials/consent, final-delivery event
  data and real pilot measurement; 30-minute outreach / <24% RTO / >70% delivery
  success / <2h median / <₹10 cost cannot be certified from simulation.
- Production SSO/individual roles, database encryption and retention; deployed webhook
  receipt, real provider inference and platform monitoring.
- GitHub/Vercel account approval not provided; not deployed.
