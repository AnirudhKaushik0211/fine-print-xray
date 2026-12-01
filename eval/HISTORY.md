# Tuning history (GATES.md section 3, rule 3)

Every tuning iteration on the DEV split is logged here with a date. Dev numbers are tuned on this data and are not evidence. Nothing in this file touches a gate, the split, a corpus file or the PII floors. The held-out split has not been read or run at any point listed here.

## 2026-11-30 tune.cjs (dry run, params file not written; runtime browser)
Iteration 1: baseline initial params (T 0.60, M 0.03, doc-type defaults); dry run to see the grid.
- doc type: W_RULES 0.5, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.05, MARGIN_RATIO 1.1; dev type accuracy blended 17/18, rules-only 17/18 (tuned on this data, not evidence)
- model: T 0.45, M 0; F0.5 0.422 (precision 0.417 over 48 model findings, recall 0.444 over 45 rules-missed instances); tuned on this data, not evidence

## 2026-11-30 tune.cjs (dry run, params file not written; runtime browser)
Iteration 2: added up to 2 generic paraphrase exemplars (cap 8) to the 43 items that had dev misses or false positives in iteration 1 (88 exemplars in data/checklists/*.json). No rule patterns changed. Dry run.
- doc type: W_RULES 0.5, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.05, MARGIN_RATIO 1.1; dev type accuracy blended 17/18, rules-only 17/18 (tuned on this data, not evidence)
- model: T 0.675, M 0.06; F0.5 0.796 (precision 0.893 over 28 model findings, recall 0.556 over 45 rules-missed instances); tuned on this data, not evidence

## 2026-11-30 tune.cjs (params written; runtime browser)
Iteration 3: FREEZE. Same data as iteration 2; parameters written to data/model-params.json with the dev result and the model SHA-256.
- doc type: W_RULES 0.5, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.05, MARGIN_RATIO 1.1; dev type accuracy blended 17/18, rules-only 17/18 (tuned on this data, not evidence)
- model: T 0.675, M 0.06; F0.5 0.796 (precision 0.893 over 28 model findings, recall 0.556 over 45 rules-missed instances); tuned on this data, not evidence

## 2026-11-30 tune.cjs (dry run, params file not written; runtime browser)
Iteration 4: notice_window number spec unit months -> days in nda, tos, vendor checklists, because the corpus convention (PREREG section 2) is days and the spec converted 60 days to 2 months. Data change only. Dry run to confirm T and M still hold.
- doc type: W_RULES 0.5, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.05, MARGIN_RATIO 1.1; dev type accuracy blended 17/18, rules-only 17/18 (tuned on this data, not evidence)
- model: T 0.675, M 0.06; F0.5 0.796 (precision 0.893 over 28 model findings, recall 0.556 over 45 rules-missed instances); tuned on this data, not evidence

## 2026-11-30 tune.cjs (dry run, params file not written; runtime browser)
Iteration 4b: rerun of iteration 4 (first call produced no output).
- doc type: W_RULES 0.5, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.05, MARGIN_RATIO 1.1; dev type accuracy blended 17/18, rules-only 17/18 (tuned on this data, not evidence)
- model: T 0.675, M 0.06; F0.5 0.796 (precision 0.893 over 28 model findings, recall 0.556 over 45 rules-missed instances); tuned on this data, not evidence

## 2026-12-01 addendum compare alignment (feat-A2, dev pairs only)
- Shingle size in js/analysis/compare.js: word bigrams when the shorter clause of a pair has fewer than 10 words (design text says 6), trigrams otherwise, so a changed number in a short clause still aligns. ALIGN_T unchanged (0.45 blended, 0.35 lexical). Checked on dev pairs pair-rental-01, pair-employment-01, pair-vendor-01, pair-nda-01 only; tuned on this data, not evidence. Not a measurement of G21 to G21c.
