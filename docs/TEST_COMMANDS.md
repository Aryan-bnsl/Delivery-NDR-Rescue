# Re-run verification
1. npm ci
2. docker compose up -d
3. Create dedicated ndr_test and ndr_eval databases. Configure TEST_DATABASE_URL and
   EVAL_DATABASE_URL; the evaluator never contacts the real sandbox.
4. npm run db:migrate; npm test; npm run lint; npm run typecheck; npm run build.
5. npm run eval and both holdout evaluations in README.
6. With a new sandbox only, configure .env and run npm run smoke; then
   LIVE_VERIFY_CONFIRM=true npm run tms:live-verify.
7. In a production-mode local build, set strong admin credentials and verify authenticated
   GET and same-origin POST; check viewer cannot POST and cross-origin POST is rejected.
   Create customer A, start chat, STOP, check no agent output/new chat rejected; create B,
   verify it starts; desk takeover, proposal, explicit yes, resolution and audit.
