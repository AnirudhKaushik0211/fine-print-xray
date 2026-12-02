# Fine Print X-ray

Client-only fine print analyser: it redacts personal details in the browser, then flags important clauses, missing clauses and true costs. Nothing leaves the browser; there is no cloud model and no API key.

(The full README, with screenshots and usage, is written by the final build step. The two sections below are required disclosures.)

## Does the in-browser model help? Rules suffice

The embedding model (vendored all-MiniLM-L6-v2, run in the browser, no key and no network) was meant to find clauses that the keyword rules miss. On held-out data it did not. Gate G6 needs a recall lift of at least +0.10 and at least 0.25 recall on the clauses the rules miss.
- Run 1 (core held-out split, 16 documents): lift -0.037, 2 of 39 rules-missed clauses found. FAIL.
- Run 2 (fresh heldout-v2 set, 16 documents, after dev-only fixes): lift +0.042, 5 of 59 rules-missed clauses found. FAIL.
On dev data the same parameters gave large lifts (+0.254 for run 2), which shows the tuning fitted the dev documents. The honest conclusion is that rules suffice: the app works without the model, the rules-only mode is the fallback the gates were designed around, and turning the model on does not make results more complete on unseen documents. Full tables: docs/eval/GATES.md, sections 6 and 7.

## Held-out contamination

During calibration of the balance meter and the compare mode (step feat-A2, commit 5e912fc, 2026-12-01), the implementer opened four documents from the addendum held-out set, text and gold: balance-04, balance-05 and balance-06 (eval/corpus-addendum/balance/) and pair-loan-01 (eval/corpus-addendum/pairs/). Nothing was tuned on them, but they were no longer unseen, so results that include them are not clean held-out evidence.

What was done about it (recorded in docs/eval/GATES.md, AMENDMENT 3):
- The four files are kept unchanged and are excluded from scoring. They are listed in eval/lib/contaminated.json, eval/run-addendum.cjs drops them from every listing, and eval/lib/heldout-guard.cjs refuses to read them, like every other held-out file, unless a runner is started in its explicit single-run held-out mode. Tuning and calibration scripts install that guard, and test/heldout-guard.test.cjs shows that a tuning script is refused.
- Four fresh replacements were written in a separate pass with new wording and invented data and not opened afterwards: balance-07, balance-08, balance-09 and pair-loan-02 (commit c521ab8, new files only).
- The balance and compare gates were measured once more, only on the uncontaminated held-out set (the untouched originals plus the replacements), with the thresholds unchanged. Results: G21 PASS (20/20), G21b PASS (21/21), G21c FAIL (decidable labels 11/12; undecidable moved clauses labelled "neutral" in 2 of 8 cases instead of "changed - review"), G25 PASS (3/3 documents identified, 18/18 cells), G25b PASS (3/3, no inversions). With only 3 balance documents and 3 pairs, these passes are weak evidence.
- The earlier table in docs/eval/ADDENDUM-RESULTS.md, measured with the four files included, stays in place and is labelled contaminated and superseded for those five gates.
