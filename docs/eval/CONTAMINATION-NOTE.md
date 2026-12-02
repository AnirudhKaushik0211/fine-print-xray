# Held-out contamination note

Same text as the 'Held-out contamination' section of README.md.

During calibration of the balance meter and the compare mode (step feat-A2, commit 8859f71, 2026-12-01), the implementer opened four documents from the addendum held-out set, text and gold: balance-04, balance-05 and balance-06 (eval/corpus-addendum/balance/) and pair-loan-01 (eval/corpus-addendum/pairs/). Nothing was tuned on them, but they were no longer unseen, so results that include them are not clean held-out evidence.

What was done about it (recorded in docs/eval/GATES.md, AMENDMENT 3):
- The four files are kept unchanged and are excluded from scoring. They are listed in eval/lib/contaminated.json, eval/run-addendum.cjs drops them from every listing, and eval/lib/heldout-guard.cjs refuses to read them, like every other held-out file, unless a runner is started in its explicit single-run held-out mode. Tuning and calibration scripts install that guard, and test/heldout-guard.test.cjs shows that a tuning script is refused.
- Four fresh replacements were written in a separate pass with new wording and invented data and not opened afterwards: balance-07, balance-08, balance-09 and pair-loan-02 (commit e04f09c, new files only).
- The balance and compare gates were measured once more, only on the uncontaminated held-out set (the untouched originals plus the replacements), with the thresholds unchanged. Results: G21 PASS (20/20), G21b PASS (21/21), G21c FAIL (decidable labels 11/12; undecidable moved clauses labelled "neutral" in 2 of 8 cases instead of "changed - review"), G25 PASS (3/3 documents identified, 18/18 cells), G25b PASS (3/3, no inversions). With only 3 balance documents and 3 pairs, these passes are weak evidence.
- The earlier table in docs/eval/ADDENDUM-RESULTS.md, measured with the four files included, stays in place and is labelled contaminated and superseded for those five gates.
