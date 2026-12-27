# Evaluation reports
- [Pilot sample 300](eval-sample_conversations.md)
- [Prior holdout 30](eval-holdout_conversations.md)
- [Prior holdout 16](eval-holdout2_conversations.md)
- [Learned classifier](ML_MODEL_EVALUATION.md)
- [Verification](VERIFICATION.md)

The original rules were developed using the 300 samples; high sample performance is
training/template fit, not evidence of real-world accuracy. The supplied holdouts
were also used in prior development and are not pristine independent samples. The
local learned classifier is trained on first turns of the pilot dataset; its
holdout results separately expose weak generalization, so it is only a high-score
proposal fallback. The full conversation reports evaluate action, selected entity
fields and mock writes, not true delivery success. Added checks for STOP-turn silence,
post-STOP messages, non-confirmation writes and duplicate writes. Action confusion
matrices and precision/recall/F1 use action labels; full correctness is stricter.
Costs assume simulator message pricing, not actual bills.
