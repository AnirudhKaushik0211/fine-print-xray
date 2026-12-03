# Fine Print X-ray: evaluation report

All numbers are copied from docs/eval/GATES.md (sections 6 and 7), docs/eval/ADDENDUM-RESULTS.md and eval/HISTORY.md. Nothing here was re-measured. Gates and thresholds were frozen before any measurement (GATES.md). The corpus is invented and was written by the same person who wrote the rules, so independence is limited. Held-out sets have 16 documents and about 110 to 120 gold clauses, so every interval is wide.
Note, 2026-12-02: the rules changed after an informal field test on 21 real public documents (see [FIELD-TEST-SUMMARY.md](FIELD-TEST-SUMMARY.md)). Every evaluation result in this report was measured on the earlier version (commit 9626068). Nothing was re-measured on the changed rules and no held-out set was run again. A dev-split comparison of the old and new rules-only output is in FIELD-TEST-SUMMARY.md; dev is tuned data, so it is not evidence.
Note, 2026-12-03: the rules-only behaviour changed again after the evaluation, in the commit that follows 0fbd170. The loan and card checklists gained a per-month stated-rate figure (M2), so a rate printed per month is shown, and the found text now says "a year" or "a month" after the rate. Name and PIN-code address spans are split after a "residing at" style marker when a name was detected before it (L4). Every evaluation result in this report was measured on the earlier version (commit 9626068, plus the field-test changes in the note above); nothing was re-measured and no held-out set was run again. No frozen region of GATES.md, gate, result file or corpus was edited. The rules-only snapshot changed for 19 documents (card and loan documents and two samples); figures, findings and not-found lists are the same for all 19, only the found-text wording and the stored checklist differ. The P0 baseline eval/clf/BASELINE-RULES-ONLY.json is kept unchanged as the pre-registration record; the current hashes, with old and new values for each changed document, are in the new file eval/clf/BASELINE-RULES-ONLY-CURRENT.json.
Note, 2026-12-03 (second note of the day): three field-test bugs (B5 wrong quotes, B6 long waiting periods, B7 Compare ranking) were fixed (branch fix/b5-b7). (B5) A finding quote that is a page header, footer or boilerplate line (a line with two or more pipes, a bare link, a page number, a template banner) is no longer shown, and a bare heading ("Voluntary Co-pay III(10)", "7 Waiting period") is no longer shown when the same item has a body clause; a heading that is the only evidence for an item is kept, and a label row that carries a figure ("Annual Percentage Rate (APR) (%) 68.40%") is not treated as a heading. In the model stage a low or medium confidence match must contain a term of the item's keyword family (its title words and the keywords of its number specs), a low confidence match that would be the only finding for an item is dropped so the item stays on the missing list, and a boilerplate line is never a model finding; high confidence model matches are exempt from the term test because they are the paraphrases the keyword family cannot see. (B6) The insurance waiting-period item gained two rules ("until the expiry of 36 months of continuous coverage", "pre-existing diseases: covered after 48 months") and may now show up to five clauses, so the long pre-existing and specified-illness waits are shown next to the 30-day initial wait. (B7) Compare lists the changes that involve a figure (a rate, fee, amount, duration or date that differs, or an added or removed clause that states one) first, each with its "Numbers changed: 3.35% -> 3.75%" line; all changes stay in the list and the labels are unchanged. The rules-only snapshot changed for the 10 insurance documents in the corpora and samples because the stored checklist changed; no document gained or lost a finding or a not-found item on the corpora (checked by comparing findings before and after). The model-stage filter was tested with unit tests on synthetic candidates only; no model run was repeated and no held-out set was run again. No frozen region, gate, result file, corpus, gold file, classifier code, weights or model file was edited, and eval/clf/BASELINE-RULES-ONLY.json is unchanged; the per-document old and new hashes are in eval/clf/BASELINE-RULES-ONLY-CURRENT.json. Wording only, no numbers changed: the insurance waiting-period found text now reads "A waiting period applies for 24 months" instead of "applies of 24 months".

## 1. Dev results (tuned on this data, not evidence)

Dev documents were used to build and tune the rules, exemplars and model parameters. These numbers show fit, not performance.

| Source | Numbers |
|---|---|
| Dev before run 1 (eval/results/dev-both-browser-2026-11-30T16-21-59-933Z.json) | G2 0.838, G3 0.904, G4 0.908, G5 0.654, G6 lift 0.185 (rules-missed recall 0.556), G7 0.893, G8 0.912, G9 0.756, G10 0.944, G10b 0.944, G11a 1.000 with 0 leaks, G11b all types 1.000, G12 0 of 126 and 0.06 per document, G13 0.716, G14 0.636, G15 0.933 |
| Dev after the dev-only fixes (eval/results/dev-both-browser-2026-12-02T06-50-32-974Z.json, from eval/HISTORY.md) | G2 0.931, G3 0.924, G4 0.909, G5 0.692, G6 lift 0.238 (31/40), G7 0.969, G8 0.971, G9 0.868, G10 1.000, G10b 1.000, G11a 70/70 with 0 leaks, G11b all 1.000, G12 0 of 126, G13 0.922, G14 11/11, G15 15/15 |

The drop from dev to held-out on G2, G6 and G10 in both runs shows the tuning fitted the dev documents.

## 2. Held-out run 1 (core held-out split, 2026-12-01)

Source: GATES.md section 6; eval/results/heldout-both-browser-2026-12-01T04-58-21-913Z.json. One invocation, browser runtime, rules and model modes, 16 documents. Frozen parameters: T 0.675, M 0.06, W_RULES 0.5, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.05, MARGIN_RATIO 1.1. Published unchanged.

| Id | Verdict | Measured (Wilson 95 percent interval) | Threshold |
|---|---|---|---|
| G1 | PASS | 143/143 and 122/122 | 100 percent |
| G2 | FAIL | 0.602 [0.508, 0.689] (65/108) | 0.80 |
| G3 | PASS | 0.930 [0.846, 0.970] (66/71) | 0.85 |
| G4 | FAIL | 0.875 [0.785, 0.931] (70/80) | 0.90 |
| G5 | PASS | 0.639 [0.545, 0.723] (69/108) | 0.50 |
| G6 | FAIL | lift -0.037; rules-missed 0.051 [0.014, 0.169] (2/39) | +0.10; 0.25 |
| G7 | FAIL | 0.667 [0.208, 0.939] (2/3) | 0.75 |
| G8 | FAIL | 0.818 [0.656, 0.914] (27/33) | 0.85 |
| G9 | FAIL | 0.540 [0.404, 0.670] (27/50) | 0.85 |
| G10 | FAIL | 0.813 [0.570, 0.934] (13/16) | 0.90 |
| G10b | PASS | 0.813 [0.570, 0.934] (13/16) | 0.80 |
| G11a | PASS | 1.000 [0.932, 1.000] (53/53); 0 leaks | 1.00 and 0 leaks |
| G11b | FAIL | NAME 21/21; ADDRESS 0.750 [0.301, 0.954] (3/4); DOB 3/3; ID_NUMBER 9/9; labelled NAME leaks 0 of 21 | 0.90 per type |
| G11c | REPORT ONLY | 7 planted, 2 redacted, 0 leaked | none |
| G12 | PASS | 0 of 96 protected spans; 0.19 false positives per document | 0; at most 2 |
| G13 | FAIL | 0.556 [0.453, 0.654] (50/90); extra numbers 1 | 0.95 |
| G14 | FAIL | 0.462 [0.232, 0.709] (6/13) | 100 percent |
| G15 | FAIL | 0.857 [0.487, 0.974] (6/7) | 100 percent |
| G16 | NOT MEASURED | static check not run in that step | pass |
| G17 | NOT MEASURED | static check not run in that step | pass |
| G19 | PASS | 200 of 200 at concurrency 1 | all pass |

## 3. Held-out run 2 (heldout-v2, 2026-12-02)

Source: GATES.md section 7 (AMENDMENT 2 written first, commit 5cd9fa2; run recorded in 2159363); eval/results/heldout-v2-both-browser-2026-12-02T07-05-02-922Z.json. One invocation, same thresholds, new fresh 16-document set. Frozen parameters from a3e6217: T 0.625, M 0.03, Z 2, U 0.65, W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1.

| Id | Run 1 | Run 2 | Run 2 measured (Wilson 95 percent interval) | Threshold |
|---|---|---|---|---|
| G1 | PASS | PASS | 124/124 and 133/133 | 100 percent |
| G2 | FAIL 0.602 | FAIL | 0.542 [0.453, 0.630] (64/118) | 0.80 |
| G3 | PASS 0.930 | PASS | 0.889 [0.796, 0.943] (64/72) | 0.85 |
| G4 | FAIL 0.875 | FAIL | 0.881 [0.782, 0.938] (59/67) | 0.90 |
| G5 | PASS 0.639 | PASS | 0.500 [0.411, 0.589] (59/118) | 0.50 |
| G6 | FAIL | FAIL | lift +0.042; rules-missed 0.085 [0.037, 0.184] (5/59) | +0.10; 0.25 |
| G7 | FAIL 2/3 | PASS | 1.000 [0.510, 1.000] (4/4) | 0.75 |
| G8 | FAIL 0.818 | FAIL | 0.346 [0.194, 0.538] (9/26) | 0.85 |
| G9 | FAIL 0.540 | FAIL | 0.290 [0.161, 0.466] (9/31) | 0.85 |
| G10 | FAIL 0.813 | FAIL | 0.625 [0.386, 0.815] (10/16) | 0.90 |
| G10b | PASS 0.813 | FAIL | 0.563 [0.332, 0.769] (9/16) | 0.80 |
| G11a | PASS | PASS | 1.000 [0.910, 1.000] (39/39); 0 leaks | 1.00 and 0 leaks |
| G11b | FAIL | PASS | NAME 0.944 (17/18); ADDRESS 6/6; DOB 1/1; ID_NUMBER 5/5; labelled NAME leaks 0 of 18 | 0.90 per type |
| G11c | REPORT ONLY | REPORT ONLY | 4 planted, 2 redacted, 0 leaked | none |
| G12 | PASS | PASS | 0 of 106; 0.06 per document | 0; at most 2 |
| G13 | FAIL 0.556 | FAIL | 0.613 [0.511, 0.706] (57/93); extra numbers 1 | 0.95 |
| G14 | FAIL 6/13 | FAIL | 0.909 [0.623, 0.984] (10/11) | 100 percent |
| G15 | FAIL 6/7 | FAIL | 0.417 [0.193, 0.680] (5/12) | 100 percent |
| G16 | NOT MEASURED | PASS | smoke test 2026-12-02, 49 of 49 checks | pass |
| G17 | NOT MEASURED | PASS | same smoke run | pass |
| G19 | PASS | PASS | npm test 388 of 388 | all pass |

What changed between the runs: fixes on dev only (commit a3e6217: numbers, cost inputs, missing-clause wording, document type, address, model z-gate, held-out guard, deterministic regex budget); a new held-out set because the run-1 set cannot be reused; same thresholds; run 1 stays published unchanged. G6 failed again: rules suffice.

Diagnosis (GATES.md section 7 notes): type detection left nda-05, tos-06 and vendor-06 unsure and mistyped loan-06; a document with an unsure or wrong type gets no checklist findings, no missing list and no costs. That explains most of G2, G8, G9, G13 and G15. On the 10 documents typed correctly in model mode, missing-clause recall was 9/9 and precision 9/18, and clause recall 64/85. These are diagnostic breakdowns, not gate values. G14 missed one of 11 (rental-07 deposit_locked, a deposit written as a multiple of rent).

## 4. G11c, known-miss group, one by one

Report only; no threshold. "Leaked" is as recorded by the runner for the exported strings.

| Run | Type, form | Redacted | Leaked |
|---|---|---|---|
| 1 | ADDRESS, unlabelled | no | no |
| 1 | BANK_ACCOUNT, bare | yes | no |
| 1 | DOB, unlabelled | no | no |
| 1 | ADDRESS, unlabelled | no | no |
| 1 | ID_NUMBER, unlabelled | no | no |
| 1 | NAME, bare | no | no |
| 1 | ADDRESS, unlabelled | yes | no |
| 2 | BANK_ACCOUNT, bare | yes | no |
| 2 | DOB, unlabelled | yes | no |
| 2 | NAME, bare | no | no |
| 2 | ADDRESS, unlabelled | no | no |

## 5. Addendum gates (GATES.md AMENDMENT 1)

Source: docs/eval/ADDENDUM-RESULTS.md. Single run on 2026-12-01 from commit d8c1580, rules-only node mode. Small sets.

| Id | Verdict | Measured | Threshold |
|---|---|---|---|
| G20 | PASS | held-out 3/3, dev 4/4 | 100 percent |
| G20b | PASS | held-out 2/2, dev 2/2 | 100 percent |
| G22 | PASS | 5 entries, 0 uncited; 11/11 tests | 0 uncited |
| G23 | PASS | recall 9/9, precision 9/9, 0 flags on no-marker documents | 0.85, 0.85, 0 |
| G23b | PASS | 3/3 | 0.80 |
| G24 | PASS | 11/11, both decoys read body | 0.90 and both decoys |
| G26 | NOT MEASURED | no gold test city in the frozen corpus | 100 percent |
| G27 | PASS | 38 documents, 0 problems | 100 percent |
| G28 | NOT MEASURED | no gold law lists in the frozen corpus | 0.90 and 0.80 |
| G29 | PASS | 38 documents, 166 export texts, 0 leaks, entered city never exported | 0 leaks |
| G30 | PASS | 94 of 94 | all pass |

### Balance and compare gates: contaminated run and uncontaminated re-measurement

Held-out documents balance-04, balance-05, balance-06 and pair-loan-01 were opened during feat-A2 calibration (commit 8859f71). The first run (feat-A3 table in ADDENDUM-RESULTS.md) included them and is labelled contaminated and superseded for these five gates. They were replaced by fresh balance-07, balance-08, balance-09 and pair-loan-02 (commit e04f09c) and the gates were measured once more on the uncontaminated set (GATES.md AMENDMENT 3; results below from ADDENDUM-RESULTS.md, 2026-12-02). 3 balance documents and 3 pairs only.

| Id | Contaminated run (superseded) | Uncontaminated run | Threshold |
|---|---|---|---|
| G21 | PASS 20/20 | PASS 20/20 | 0.90 |
| G21b | PASS 21/21 | PASS 21/21 | 0.85 |
| G21c | FAIL, decidable 11/13; undecidable 5/7 | FAIL, decidable 11/12 (passes that part); undecidable 6/8 | 0.90 and 100 percent |
| G25 | FAIL, identified 2/3; cells 12/18 | PASS, identified 3/3; cells 18/18 | 0.90 and 0.80 |
| G25b | FAIL, tilt 2/3 | PASS, tilt 3/3; 0 inversions | 0.80 and 0 inversions |

The contaminated G25 and G25b failures came from balance-04, which the type detector left unsure. The G21c failure is the moved-clause defect: undecidable moved clauses read "neutral" instead of "changed - review".

## 6. Deviations and caveats

- "Zero leaks of planted PII in exported text" is narrowed (design.md section 20 row, quoted in the build report). G11a PASS does not mean the brief's gate is met in full.
- Run 2 used a fresh held-out set because the run-1 set cannot be re-run. The author of the rules also wrote both sets.
- The addendum balance and compare gates used a held-out set in which four documents were replaced after contamination. The thresholds were not changed.
- G26 and G28 have no gold data and were not measured.
- Addendum measurements are in rules-only node mode, not the shipping browser blend.
- Default parallel `npm test` can crash whole files on the 20 ms adversarial regex budget under CPU load; this flake was made deterministic in step f (eval/HISTORY.md) and is checked again in the build report.

## 7. The in-browser model: tested three times, opt-in Deeper scan

The embedding model was tested three times: held-out run 1 (lift -0.037, 2 of 39 rules-missed clauses found), held-out run 2 (lift +0.042, 5 of 59) and the real-contract benchmark (EXT-4 lift +0.056, 19 of 91 rules-missed clauses recovered; docs/eval/REAL-CONTRACT-BENCHMARK.md). It gave small gains, below the pre-registered marks every time. Rules suffice: the evaluation does not show the model making results more complete in a way that justifies loading it for everyone.

Owner decision: rules-only is the default. The model is an opt-in "Deeper scan", off by default. On the real-contract benchmark it helped most on liability caps (0.64 to 0.89), terms-of-service unilateral changes (0.50 to 0.61) and the NDA confidentiality term (0.54 to 0.69), at some precision cost. The evaluation runners still run both modes. With the toggle off the app uses the same pipeline call as the rules-only evaluation (embedder null); a test checks the dev-corpus output byte for byte.

First-visit download, measured: about 47.3 MB before, about 1.1 MB now (Deeper scan off). Ticking Deeper scan adds about 46 MB.

## 8. AI features A, C and D (AMENDMENTS 5 to 7)

Source: eval/clf/results/clf-heldout.json, eval/ask/results/ask-heldout.json, eval/simplify/results/d-result.json. Each runner ran once, in FEAT-005, after the gates were committed. The full tables, the per-category table, the Wilson and McNemar figures, the sizes added and the limits are in README.md, section "AI features: classifier, Ask your document, Highlight to simplify". Summary: A does not ship (A3b -0.0504 against a mark of -0.05; recall 0.744 to 0.876, precision 0.804 to 0.754); C1 fails at 0.491 against 0.5, C2 passes (+0.153, McNemar p 2.2e-25), Ask ships behind Deeper scan with the caveat sentence; D evaluation NOT RUN because the probe found no built-in AI, 49 safeguard and service unit tests pass. Limits: one author, one rater, small sets, units within a contract not independent.

Ask display floor (added after the C evaluation, 2026-12-03). A live-site test showed Ask returning three matches for questions the document cannot answer. The Ask view now shows "No close match in this document" when the best score is under 0.35, and no longer labels results Strong, Possible or Weak (it says Close wording or Loose wording, and states that similarity does not mean the quote answers the question). The floor is the pre-registered Possible label threshold (0.35). It was chosen on the 25 dev (cDev) documents only (900 units: 285 with gold, 615 without), by a rule written before looking: the largest 0.05 step that hides at most 5 percent of the dev top-3 hits. At 0.35 it hides 6 of 142 dev hits (4.2 percent) and 161 of 615 gold-absent units (26 percent); at 0.40 it would hide 22 of 142 hits (15.5 percent). No held-out per-unit or per-question outcome was used. On dev the top-3 hit rate among units that are shown stays at 0.51 for every floor from 0.25 to 0.50, so the floor does not make the remaining results more reliable, and best scores for gold-present and gold-absent units overlap heavily (dev medians 0.52 and 0.42). Some unanswerable questions will therefore still return loose matches. Dev is tuned data, so these are descriptions, not evidence. It is a display rule only: retrieval, embeddings, ranking, ASK_FLOOR (0.25) and the measured results (C1 0.4914 fail, C2 pass, top-3 and top-1 tables above) are unchanged and were not re-measured. The display floor was not evaluated on the held-out set, so how often it hides a correct answer is not measured. Ask also widens each quote to the whole sentence and skips bare headings; this changes only what is shown, not the ranking.
Ask label floor, rule written before running (2026-12-03). "Close wording" should only mean something when the score is well above the display floor. Rule, applied to the 25 dev (cDev) documents only: CLOSE_FLOOR = the smallest 0.05 step, not below the existing 0.50, at which at most 25 percent of the dev gold-absent units have a best score at or above the step. The table below is produced by scripts/ask-dev-label-floor.cjs, which reads only the cDev documents and refuses to touch any held-out split.

| Label floor F | Gold-absent units with best >= F (of 615) | Gold-present units with best >= F (of 285) | Top-3 hit rate among gold-present units with best >= F |
|---|---|---|---|
| 0.40 | 352 (57.2%) | 239 (83.9%) | 120/239 (50.2%) |
| 0.45 | 258 (42.0%) | 203 (71.2%) | 103/203 (50.7%) |
| 0.50 | 152 (24.7%) | 164 (57.5%) | 82/164 (50.0%) |
| 0.55 | 89 (14.5%) | 109 (38.2%) | 50/109 (45.9%) |
| 0.60 | 36 (5.9%) | 61 (21.4%) | 32/61 (52.5%) |
| 0.65 | 11 (1.8%) | 30 (10.5%) | 18/30 (60.0%) |
| 0.70 | 3 (0.5%) | 7 (2.5%) | 5/7 (71.4%) |

The rule gives CLOSE_FLOOR = 0.50 (24.7 percent of dev gold-absent units are at or above it; 0.45 would be 42.0 percent). The value equals the existing STRONG threshold, so the "Close wording" cut-off does not move. It is now its own named constant, and the rule is on record. Dev is tuned data, so the table describes, it does not prove: the top-3 hit rate stays near 0.50 at every floor up to 0.60, so a higher score does not make a quote more likely to answer the question.

Ask display changes, 2026-12-03, made after the C evaluation (display only; retrieval, embeddings, ranking, DISPLAY_FLOOR 0.35, ASK_FLOOR 0.25 are untouched). (1) "Close wording" is shown only at or above CLOSE_FLOOR (0.50); below it the label is "Loose wording". (2) Every result row now says "may not answer your question" next to its similarity score. (3) Page furniture is skipped before display: lines with two or more pipe separators, short lines that are only a link, "Page N of M", and lines that start with "Free template", "Downloaded from", "Disclaimer" or "All rights reserved" or contain a copyright sign. (4) Ask always quotes the redacted text, even while Show original is on (the earlier version showed original text there with a warning, so originals now appear only in the document pane). C1 0.4914 (fail) and C2 (pass) and every other measured number are unchanged and were not re-measured. None of these display changes was evaluated on the held-out set.

### 8a. Feature A, run 2 (AMENDMENT 8): not shipped
Source: eval/clf/results/clf-cv2.json (raw, untouched), docs/eval/CLF-RUN2-VERDICT.md. Run 1 (section 8 above, eval/clf/results/clf-heldout.json) stays published unchanged; both tables are kept.

| Gate | Mark | Run 1 | Run 2 |
|---|---|---|---|
| A1 | at least +0.10 | +0.1317 pass | +0.1559 pass |
| A2 | at least 0.25 | 0.5149 pass | 0.5733 pass |
| A3a | at least 0.60 | 0.7537 pass | 0.7521 pass |
| A3b | at least -0.05 | -0.0504 FAIL | -0.0562 FAIL |
| A3c | at most 0.50 | 0.3667 pass | 0.4393 pass |
| A4 | at least 0.50 | 0.6645 pass | 0.6553 pass |
| A5a | at least -0.02 | +0.0573 pass | +0.0833 pass |
| A5b | at least -0.05 | -0.0335 pass | -0.0239 pass |

What changed: only the per-head threshold and how it is chosen (dev rule: grid 0.05 to 0.95 plus off, feasible when development precision change is at least -0.03, pick the largest recall lift; ties by precision, then threshold sum). Models were retrained per fold; gates, marks and hyperparameters unchanged.

Disjointness: run 2 is a pooled out-of-fold estimate by 5-fold nested cross-validation over the 305 training documents, not an independent held-out set, because no fresh CUAD documents exist (150 + 305 + 55 = 510). Each fold was scored by a model and thresholds that never saw it; folds share no company or duplicated text; the 150 run-1 held-out and 55 sample documents were not read. Known leakage: lambda and the enabled heads were chosen in run 1 using all 305 documents, so the estimate may be slightly optimistic.

Verdict: A3b fails (-0.0562 against -0.05), so by the pre-registered rule the classifier does not ship and run 2 is final. Recall rose from 0.728 to 0.884 and precision fell from 0.808 to 0.752. No product code changed; the "rules suffice" conclusion in section 7 stands for the embedding model, and feature A is recorded as two failed attempts, the first by 0.0004 and the second by 0.0062.
