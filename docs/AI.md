# Conversation intelligence
This version has real locally trained supervised classification and optional LLM
integration, separate from deterministic business policy authorization.

1. Rules recognize explicit STOP, affirmative confirmation, address/pincode, time slot
   and common multilingual intents. No LLM output authorizes sensitive writes.
2. On unknown turns, configured LLM receives bounded structured context and returns
   strict Zod-validated intent, confidence, sentiment, relative date and slot. Malformed
   output, failure and low confidence abstain; 429/retryable 5xx have bounded retry.
3. Offline logistic regression estimates action labels from first-turn text and char
   features. High scores may propose only permitted next steps; otherwise abstain.
   Uncalibrated scores are not rescue probabilities.
4. Policy validates date/pincode and waits for explicit confirmation. Human review
   handles unresolved cases. Model-only possible opt-out suppresses communication
   locally and flags review instead of remote write.
5. Audits include labels, model score/confidence and sentiment if available, not raw input.

Real customer text stays with local inference endpoint (loopback origin). External
provider requests require demo mode and explicit synthetic-input flag. Redaction is not
universal anonymization. External or local live LLM endpoint requires user configuration
and has not been tested with a real provider; mock-response validation tests exist.
See ML_MODEL_EVALUATION.md and eval-* for measured classifier and conversation results.
No evidence of independent real customer accuracy or actual delivery success.
Native Hindi/Tamil/Hinglish templates require language review; not all languages covered.
