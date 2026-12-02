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

## 2026-12-02 tune.cjs (dry run, params file not written; runtime browser)
Iteration 5 (core fix v2, dev only): number words 1-999 and percent words, Rs N L and lakh+thousand compounds, money basis read only when it qualifies the amount, annual specs accept an unqualified amount, numbered lines kept whole when short, auto-renewal r4 rule, tos/employment doc-type signals, address labels and unit-style addresses, 79 items brought to 8 exemplars from a generic bank, new z-score gate Z and missing-clause wording threshold U added to the grid. Dry run.
- doc type: W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1; dev type accuracy blended 18/18, rules-only 18/18 (tuned on this data, not evidence)
- missing wording: U 0.65; dev missing precision 0.846, recall 0.971 (tuned on this data, not evidence)
- model: T 0.625, M 0.03, Z 2; F0.5 0.917 (precision 0.971 over 34 model findings, recall 0.750 over 44 rules-missed instances); tuned on this data, not evidence

## 2026-12-02 tune.cjs (params written; runtime browser)
Iteration 6: FREEZE for run 2. Same data and code as iteration 5; parameters written to data/model-params.json.
- doc type: W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1; dev type accuracy blended 18/18, rules-only 18/18 (tuned on this data, not evidence)
- missing wording: U 0.65; dev missing precision 0.846, recall 0.971 (tuned on this data, not evidence)
- model: T 0.625, M 0.03, Z 2; F0.5 0.917 (precision 0.971 over 34 model findings, recall 0.750 over 44 rules-missed instances); tuned on this data, not evidence

## 2026-12-02 tune.cjs (params written; runtime browser)
Iteration 7: FREEZE for run 2 (replaces iteration 6). Added after iteration 6, dev only: number selection falls back to the only spec of a kind when the clause has none of its keywords (ambiguity checked), generic synonyms in number near-keywords, N monthly sums/payments/parts read as tenure. Parameters written.
- doc type: W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1; dev type accuracy blended 18/18, rules-only 18/18 (tuned on this data, not evidence)
- missing wording: U 0.65; dev missing precision 0.846, recall 0.971 (tuned on this data, not evidence)
- model: T 0.625, M 0.03, Z 2; F0.5 0.917 (precision 0.971 over 34 model findings, recall 0.750 over 44 rules-missed instances); tuned on this data, not evidence

## 2026-12-02 tune.cjs (params written; runtime browser)
Iteration 8: FREEZE for run 2 (replaces iteration 7). Added after iteration 7, dev only: loan_terms and emi_terms rule for 'N (equal) monthly instalments/sums/payments/parts'. Parameters written; these are the parameters used for heldout-v2.
- doc type: W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1; dev type accuracy blended 18/18, rules-only 18/18 (tuned on this data, not evidence)
- missing wording: U 0.65; dev missing precision 0.846, recall 0.971 (tuned on this data, not evidence)
- model: T 0.625, M 0.03, Z 2; F0.5 0.912 (precision 0.969 over 32 model findings, recall 0.738 over 42 rules-missed instances); tuned on this data, not evidence

## 2026-12-02 tune.cjs (params written; runtime browser)
Iteration 9: FREEZE for run 2 (replaces iteration 8). Added after iteration 8, dev only: processing_fee rule for 'charge/fee for processing', bundled_insurance rule for mandatory life/credit cover. Parameters written; these are the parameters used for heldout-v2.
- doc type: W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1; dev type accuracy blended 18/18, rules-only 18/18 (tuned on this data, not evidence)
- missing wording: U 0.65; dev missing precision 0.868, recall 0.971 (tuned on this data, not evidence)
- model: T 0.625, M 0.03, Z 2; F0.5 0.923 (precision 0.969 over 32 model findings, recall 0.775 over 40 rules-missed instances); tuned on this data, not evidence

## 2026-12-02 core fix before run 2: diagnosis on the DEV split only (step a)
Run 1 on the core held-out split failed G2, G4, G6, G7, G8, G9, G10, G11b, G13, G14 and G15 (GATES.md section 6). Those numbers are final. No held-out document was opened, read, printed or run for this diagnosis; everything below comes from the 18 dev documents and from new dev-only cases written into unit tests (test/corefix.test.cjs, test/numbers.test.cjs).
Root causes found on dev (rules-only baseline before the fixes: clause recall 85/130, missing-clause precision 33/80, numbers 69/102, cost 6/11, refusals 14/15, doc type 17/18):
1. Numbers and cost inputs are read only from findings. When no rule found the clause (paraphrased wording), the number was never read, so a cost calculator returned "cannot compute" for a value that was in the text. Most dev number misses (rental-02, loan-02, employment-02, nda-02, insurance-02) were of this kind, not parse errors.
2. Number selection required one of the spec's "near" keywords within 60 characters. A paraphrased clause found by the model ("tell the other side 3 months in advance") has none of them, so even model findings gave no number.
3. Money basis: "per month" / "monthly" anywhere in the next 25 characters set the basis, so "annual CTC is Rs 14,40,000 (cost to company), payable monthly" was read as monthly and rejected by the annual CTC spec (employment-01: ctc_annual missed, notice buy-out could not compute). Annual specs also rejected amounts with no stated basis.
4. Indian number formats: Rs 1,50,000, Rs. 2.5 lakh, crore and "/-" were already parsed correctly. Missing were: "Rs 5L" and "Rs 1.5 L" (read as Rs 5 and Rs 1.50), "Rs 1 lakh 50 thousand" (read as Rs 1 lakh), number words beyond a short list (forty-five, twenty, one hundred and eighty) and percent words ("twelve percent", "per cent" spelt with a space handled, words not).
5. Sentence segmentation split a numbered line at each full stop, so "joining bonus of Rs 2,00,000. If you resign within 12 months ... repay" became two clauses and the clawback finding lost its amount.
6. Tenure written as "24 equal monthly sums" or "6 monthly parts" was not read (only instalments and EMIs were).
7. Missing-clause precision: every mandatory item with no finding was reported "Not stated". On dev 47 of 80 rules-only reports were items that are present but worded without rule keywords. With the model on, the near-miss passage was shown but the item was still counted as not stated.
8. Doc type: tos-02 (a membership terms document with no "terms of service" wording) read as vendor; after the first tos signal changes employment-02 (a "staff member" contract) read as tos. The signals named only one wording per concept.
9. Address redaction: "Address of the Premises: Flat 201, ..." and unit-style addresses with no label and no PIN code were not redacted. Labelled addresses with a PIN were already handled.
10. Why the model added no recall on held-out run 1: (a) the threshold T 0.675 was fitted to dev clauses that score 0.8 and above against exemplars written while looking at dev; held-out paraphrases scored lower, and an absolute threshold does not transfer; on dev, absent items still reach 0.75 against some clause, so no absolute T separates present from absent; (b) 79 items had only 4 to 6 exemplars, many close to dev wording; (c) segmentation split numbered lines, so the clause embedded was half a sentence; (d) pooling and normalisation are correct (mean pooling, L2-normalised, same in browser and node; checked by embed.js tests), and only items with no rule candidate are scored, which is the intended design. A leave-one-document-out check on dev cached vectors: absolute gate (T 0.675, M 0) precision 0.694, recall 0.556 on rules-missed; with a within-document z-score gate (T 0.575, Z 2, M 0.03) precision 0.778, recall 0.600. Dev only, not evidence.
Fixes (step b, dev only; every fix has a unit test in test/corefix.test.cjs or test/numbers.test.cjs):
- js/analysis/numbers.js: number words 1 to 999 for durations and percent; percent words; "Rs 5L" / "Rs 1.5 L"; lakh or crore followed by "N thousand"; money basis only when it qualifies the amount itself.
- js/analysis/pipeline.js: annual money specs accept an amount with no stated basis; when the item has only one spec of a kind and the clause has none of its keywords, the clause's number of that kind is used, with the ambiguity check on (two different values = ambiguous, so the calculator refuses); "N monthly sums/payments/parts/repayments" read as tenure; params.U passed to the missing logic.
- js/analysis/segment.js: a numbered or lettered line of at most 450 characters stays one clause.
- js/analysis/match.js: optional within-document z-score gate Z (a candidate must stand out from the document's other clauses for that item); closest-passage floor min(U, T - 0.08).
- js/analysis/missing.js and js/ui/view-results.js: with the model on, a mandatory item whose closest passage scores at least U is listed as "Not clearly stated" with that passage, not as "Not stated". Rules-only wording unchanged.
- data/checklists: auto_renewal r4 ("renews automatically"), loan_terms/emi_terms rule for "N monthly instalments/sums", processing_fee rule ("charge for processing"), bundled_insurance rule (mandatory life/credit cover); generic synonyms added to number near-keywords; every item brought to 8 exemplars from a generic exemplar bank written from general knowledge of contract wording, not from dev or held-out text.
- data/doctypes.json: tos signals for membership/usage conditions and "the app"/"we can"; employment signals for "staff member", "monthly pay", "trial period", "resign", "N months ahead".
- js/pii/extra.js: address labels "Address of the Premises/Property/Tenant/...", "Premises Address", "Site Address"; unit-style addresses (Flat/Plot/House/Shop/Unit N, then 2 to 6 comma parts) without a PIN.
- eval/tune.cjs: grid extended with Z in {0, 1.5, 2, 2.5, 3} and U in {none, 0.50 ... 0.65}; tie rules unchanged.
Frozen for run 2 (data/model-params.json, iteration 9): T 0.625, M 0.03, Z 2, U 0.65, W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1.
Dev after the fixes (eval/results/dev-both-browser-2026-12-02T06-50-32-974Z.json, browser runtime, tuned on this data, not evidence): G2 0.931, G3 0.924, G4 0.909, G5 0.692, G6 lift 0.238 (rules-missed 31/40), G7 0.969, G8 0.971, G9 0.868, G10 1.000, G10b 1.000, G11a 70/70 with 0 leaks, G11b all 1.000, G12 0 of 126, G13 0.922 (FAIL on dev), G14 11/11, G15 15/15. The run-1 drop from dev to held-out says these dev numbers will not transfer one to one.

## 2026-12-02 adversarial regex budget made deterministic (step f)
test/checklist.test.cjs and every file that loads checklists failed at random under parallel npm test with "pattern is too slow on the adversarial set": the 20 ms budget in js/analysis/checklist.js was one wall-clock pass, so a busy CPU (other processes at 88 percent during this step) pushed safe patterns over it. The budget is unchanged (20 ms). Each pattern is now timed up to 8 times and fails only if every attempt is over budget; a pattern that takes more than 400 ms on one attempt is failed at once. A pattern that backtracks badly is slow on every attempt; a busy machine is not. The catastrophic-pattern test still fails as before (a*a*a*b).
