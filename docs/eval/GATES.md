# Fine Print X-ray: pre-registered evaluation gates

Version 1.0. Written and committed BEFORE any measurement, any corpus authoring and any tuning run. Source: design.md revision 4, sections 16.1 to 16.6 (core gates only). Convention follows listing-mismatch (docs/SPEC.md): a frozen region, gate ids, PASS/FAIL/INCONCLUSIVE verdicts, amendments recorded outside the frozen region.

<!-- FROZEN:BEGIN -->

## 1. Rules of pre-registration

1. This frozen region (between FROZEN:BEGIN and FROZEN:END) MUST NOT be edited to fit a result. Any later edit is an amendment: it is recorded in docs/eval/AMENDMENTS.md (outside this region) with date, reason and which numbers become post-hoc.
2. The commit that adds this file precedes every corpus file, every result file and every tuning run in git history. The commit message records this.
3. Comparisons use unrounded values. "At least" means >=. "Exactly 0" means no instance.
4. Gate verdicts are PASS, FAIL, or NOT MEASURED. A gate that cannot be measured is reported as NOT MEASURED with the reduced claim stated; it is never dropped silently.
5. Failures are reported as they are. Thresholds are never changed after the held-out run.

## 2. Dev / held-out split rule

1. Corpus: synthetic documents only (no real people, no Amazon data). Planned size is 34 single documents: 18 dev and 16 held-out, balanced per document type (rental 3/2, employment 3/2, loan 2/2, card_emi 2/2, insurance 2/2, nda 2/2, tos 2/2, vendor 2/2).
2. The split is assigned by a fixed table by document id, before any measurement, and never by outcome. It is stored in eval/corpus/split.json.
3. A document id is in exactly one split. The split file and the corpus file hashes (SHA-256) are committed before any tuning.
4. Held-out documents are authored in a separate pass, with different wording banks, and are not opened during development, rule writing or tuning. Only the held-out runner reads them.
5. Corpus files are frozen once committed. A defect found later is reported as a deviation, not repaired.

## 3. Tuning rule

1. Tunable on DEV ONLY: model similarity threshold T, margin M, document-type constants, rule patterns, exemplar wording.
2. NOT changeable after this file is committed: any gate or threshold in section 5, the split, any held-out file, the PII per-type minimum confidence floors in section 4.
3. Every tuning iteration is logged with a date in eval/HISTORY.md.
4. Dev numbers are reported in a separate table labelled "tuned on this data, not evidence". Only held-out numbers count as evidence.
5. The model runtime for gated numbers is pre-registered: browser (WASM, the shipping runtime). The node runtime is a fallback only if the browser runner cannot start (error recorded); in that case T and M are re-tuned in node on dev first and every model gate is labelled "not the shipping runtime". The runtime is not chosen after seeing numbers.

## 4. Held-out is reported once

1. After tuning, the frozen parameters are committed (data/model-params.json). Then the held-out run is executed exactly once.
2. No second held-out run is allowed, including after a crash that produced partial numbers, unless the crash happened before any metric was computed and the reason is written in the report. A failed held-out run is reported as is, including each failing gate.
3. The runner refuses a held-out run when: gates or split are uncommitted or modified; results exist that predate the gates commit; corpus hashes differ; a held-out result file already exists.
4. Metric definitions (match = span overlap of at least 50 percent of the shorter span, in original-text offsets) follow design.md section 16.4. Proportions are reported with Wilson 95 percent intervals; held-out has about 110 gold-present instances and 16 documents, so intervals are wide and the report says so.

PII parameters fixed now: per-type minimum guard confidence = AADHAAR 0.50, PHONE 0.50, EMAIL 0.50, CARD 0.50, GSTIN 0.50, PAN 0.35, IFSC 0.35, UPI 0.35, BANK_ACCOUNT 0.35. Initial model parameters before tuning: T = 0.60, M = 0.03.

## 5. Gates

"Model mode" = rules plus the vendored in-browser embedding model. "Rules mode" = the rules-only fallback. Verdict of record = the single held-out run, except "every run" gates which must hold on every run of both splits.

| Id | Metric | Threshold | Applies to |
|---|---|---|---|
| G1 | Span grounding: every finding and number reference satisfies bounds and slice equality, and the quote shown equals the analysed text sliced at its span | 100 percent (by construction; any failure is a bug) | every run, both modes |
| G2 | Clause recall, model mode (TP / gold-present instances) | at least 0.80 | held-out |
| G3 | Clause precision, model mode (findings matching a gold instance / all findings) | at least 0.85 | held-out |
| G4 | Clause precision, rules mode | at least 0.90 | held-out |
| G5 | Clause recall, rules mode (fallback floor) | at least 0.50 | held-out |
| G6 | Model lift: recall(model) - recall(rules) over all gold-present instances; and model recall on the instances rules-only misses | at least +0.10, and at least 0.25 on the rules-missed subset | held-out |
| G7 | Precision of model-sourced findings | at least 0.75 | held-out |
| G8 | Missing-clause recall, model mode (gold-absent mandatory items reported "Not stated") | at least 0.85 | held-out |
| G9 | Missing-clause precision, model mode | at least 0.85 | held-out |
| G10 | Document type accuracy, blended mode ("unsure" counts wrong) | at least 0.90 | held-out |
| G10b | Document type accuracy, rules-only mode | at least 0.80 | held-out |
| G11a | PII recall on planted structured identifiers in the gated group (AADHAAR, PAN incl. lowercase, PHONE, EMAIL, UPI incl. unknown-handle, IFSC incl. lowercase, labelled BANK_ACCOUNT, CARD, GSTIN), and leaks of those values in exported Markdown, HTML, summary text | recall = 1.00 and exactly 0 leaks | held-out (reported for dev) |
| G11b | PII recall on planted heuristic types in the gated group (NAME, ADDRESS, DOB, ID_NUMBER, in the labelled or honorific forms the heuristics target), per type; every miss listed. NAME values planted with an honorific or "Name:" label must additionally have zero leaks in exported text | at least 0.90 per type; zero leaks for honorific/labelled NAME | held-out |
| G11c | Known-miss group (unlabelled account number, unlabelled DOB, unlabelled ID number, bare name, unlabelled address): counts redacted and leaked, listed one by one | report only, no threshold | held-out |
| G12 | False redaction: protected money amounts, percentages, durations and obligation dates overlapped by any active redaction; and non-PII false positives per document | exactly 0 protected spans redacted; non-PII false positives at most 2 per document on average | held-out; the zero also on every run |
| G13 | Number extraction exact match on gold numbers (Indian formats: lakh/crore, 1,50,000, Rs. 2.5 lakh) | at least 0.95 | held-out |
| G14 | Cost exact match on computable cases (money equal within Rs 1; rates within 0.05 percentage points) | 100 percent | held-out |
| G15 | Cannot-compute cases refused ("cannot compute" returned, no numeric value) | 100 percent | held-out |
| G16 | Export contains placeholders and not originals (string and DOM check, all export formats) | pass | static (smoke test) |
| G17 | Privacy smoke test: only 127.0.0.1 requests, no document text in browser storage | pass | static (smoke test) |
| G19 | Unit tests (redaction incl. not redacting money/percent/duration, span grounding, missing-clause logic, Indian number extraction, cost maths) | all pass | static |

Not gated here: the addendum features (compare mode, law notes, jurisdiction, balance meter, deadlines, vague flags) are UNCONFIRMED by the owner (design.md section 1 provenance note). If the owner confirms any of them, their gates (design.md G20 to G28) are added by an amendment BEFORE any measurement of that feature; otherwise they are not claimed.

Rationale: G2 and G3 sit where a useful tool would sit, not where a pass is guaranteed. G6 justifies the model: if the lift is under 0.10 the honest conclusion is "rules suffice" and the README says so. G11a and G12 are strict because one leaked structured identifier or one redacted rupee amount defeats the purpose. G4 exceeds G3 because the fallback should say less rather than be wrong. G14 and G15 are 100 percent because they are deterministic arithmetic on extracted inputs, so any miss is a bug.

<!-- FROZEN:END -->

## 6. Verdict table (filled after the single held-out run)

Source: eval/results/heldout-both-browser-2026-12-01T04-58-21-913Z.json, one invocation of `node eval/run.cjs --split heldout --i-understand-single-run` on 2026-12-01, browser runtime (headless Edge, WASM, the pre-registered shipping runtime), rules and model modes, 16 documents, model SHA-256 afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1. Frozen parameters: T 0.675, M 0.06, W_RULES 0.5, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.05, MARGIN_RATIO 1.1 (data/model-params.json, committed in ce085e7). The run did not crash and was not repeated. Held-out has about 108 gold-present instances and 16 documents, so the intervals are wide. Nothing was changed after seeing these numbers.

| Id | Verdict | Measured value (Wilson 95 percent interval where a proportion) | Threshold |
|---|---|---|---|
| G1 | PASS | 143/143 and 122/122 checked items grounded | 100 percent (by construction; any failure is a bug) |
| G2 | FAIL | 0.602 [0.508, 0.689] (65/108) | at least 0.80 |
| G3 | PASS | 0.930 [0.846, 0.970] (66/71) | at least 0.85 |
| G4 | FAIL | 0.875 [0.785, 0.931] (70/80) | at least 0.90 |
| G5 | PASS | 0.639 [0.545, 0.723] (69/108) | at least 0.50 |
| G6 | FAIL | lift -0.037 (need >= 0.1); model recall on rules-missed 0.051 [0.014, 0.169] (2/39) (need >= 0.25) Lift is below 0.10: the honest conclusion is that rules suffice. | at least +0.10, and at least 0.25 on the rules-missed subset |
| G7 | FAIL | 0.667 [0.208, 0.939] (2/3) | at least 0.75 |
| G8 | FAIL | 0.818 [0.656, 0.914] (27/33) | at least 0.85 |
| G9 | FAIL | 0.540 [0.404, 0.670] (27/50) | at least 0.85 |
| G10 | FAIL | 0.813 [0.570, 0.934] (13/16) | at least 0.90 |
| G10b | PASS | 0.813 [0.570, 0.934] (13/16) | at least 0.80 |
| G11a | PASS | recall 1.000 [0.932, 1.000] (53/53); leaks 0 | recall = 1.00 and exactly 0 leaks |
| G11b | FAIL | NAME 1.000 [0.845, 1.000] (21/21); ADDRESS 0.750 [0.301, 0.954] (3/4); DOB 1.000 [0.439, 1.000] (3/3); ID_NUMBER 1.000 [0.701, 1.000] (9/9); honorific/labelled NAME leaks 0 of 21 | at least 0.90 per type; zero leaks for honorific/labelled NAME |
| G11c | REPORT ONLY | 7 planted known-miss values: 2 redacted, 0 leaked | report only, no threshold |
| G12 | PASS | 0 of 96 protected spans redacted; non-PII false positives 0.19 per document | exactly 0 protected spans redacted; non-PII false positives at most 2 per document on average |
| G13 | FAIL | 0.556 [0.453, 0.654] (50/90); extra numbers 1 | at least 0.95 |
| G14 | FAIL | 0.462 [0.232, 0.709] (6/13) | 100 percent |
| G15 | FAIL | 0.857 [0.487, 0.974] (6/7) | 100 percent |
| G16 | NOT MEASURED | static check was not run in this step | pass |
| G17 | NOT MEASURED | static check was not run in this step | pass |
| G19 | PASS | static check passed | all pass |

Notes on the table:

- G6 FAIL. Model mode found fewer instances than rules-only alone (lift -0.037) and recovered 2 of the 39 instances the rules missed. On held-out data the conclusion is that rules suffice; the model did not help. On dev the same parameters gave lift +0.185, which was tuned on this data and is not evidence.
- G2, G3, G7, G8, G9, G10: model-mode claims are not supported except G3 (precision 0.930). G7 rests on only 3 model-sourced findings (2 correct), so its interval is [0.208, 0.939]. G9 shows many false "Not stated" reports (27 of 50 correct). G10 equals G10b (13/16 each); the 3 held-out documents with a wrong or unsure type also affect missing-clause results.
- G4 FAIL: rules-mode precision 0.875 against 0.90.
- G11b FAIL: ADDRESS recall 3/4 (0.750) is below 0.90 on a denominator of 4. NAME, DOB and ID_NUMBER pass; no honorific or labelled NAME leaked.
- G11a PASS and G12 PASS: 53 of 53 gated structured identifiers redacted, 0 leaks, 0 of 96 protected spans redacted. G11a/G11b/G12 also held on dev. G1 held on every run of both splits.
- G13, G14, G15 FAIL: number extraction 50/90 and cost exact match 6/13 on held-out; one cannot-compute case returned a value (6/7). These are deterministic stages, so each miss is a defect to fix in a later change, not a threshold to move.
- G16 and G17 NOT MEASURED in this step (they belong to the smoke test, not the eval corpus). Reduced claim: no claim is made here that exports are placeholder-only across all formats or that no document text reaches browser storage, beyond the G11a export leak count above (0 leaks in Markdown, HTML and summary text for planted structured identifiers).
- G19 PASS: npm test, 200 of 200 pass when run with --test-concurrency=1. In the default parallel run, test/checklist.test.cjs can fail its 20 ms adversarial regex budget under load; this is a timing flake, not a logic failure.
- Addendum corpus (eval/corpus-addendum/) was not measured in this step.

### Dev results (tuned on this data, not evidence)

Source: eval/results/dev-both-browser-2026-11-30T16-21-59-933Z.json, same frozen parameters. G2 0.838, G3 0.904, G4 0.908, G5 0.654, G6 lift 0.185 (rules-missed recall 0.556), G7 0.893, G8 0.912, G9 0.756 (FAIL), G10 0.944, G10b 0.944, G11a 1.000 with 0 leaks, G11b all types 1.000, G12 0 of 126 and 0.06 false positives per document, G13 0.716 (FAIL), G14 0.636 (FAIL), G15 0.933 (FAIL). The drop from dev to held-out on G2, G6 and G10 shows the tuning fitted the dev documents.
## AMENDMENT 1 (addendum gates, pre-registered 2026-12-01, outside the frozen region)
Status: written and committed BEFORE any addendum feature was measured. No addendum measurement of any kind (deadline, vague, location, balance, compare, law list, jurisdiction, questions, addendum export) had been run when this section was committed. The frozen region and section 2 are unchanged. This amendment resolves the "Not gated here" note above: the owner approved all addendum items for this build on 2026-11-30 (scope-addendum.md, "Owner confirmation"), so the gates below are added before the first measurement of each feature, as that note requires.
Corpus: eval/corpus-addendum/ (frozen, MANIFEST.json lists SHA-256 per file; split.json assigns dev or held-out by id). Tuning on addendum dev files only; the addendum held-out files are read once, by one run. Comparisons use unrounded values; "exactly 0" means no instance. Proportions are reported with Wilson 95 percent intervals. A gate for a feature that is hidden from the UI under the tier hide rule (a feature is hidden only if its tests fail at validation) is reported "not shipped", not failed, with the reason. Thresholds below are never changed after the held-out addendum run.
| Id | Metric | Threshold | Applies to |
|---|---|---|---|
| G20 | Cancel-by date and end date exact match (ISO date equal) on the computable deadline cases | 100 percent of computable cases | held-out and dev |
| G20b | Non-computable deadline cases return "cannot compute" with the gold `missing` reason and return no date | 100 percent of non-computable cases | held-out and dev |
| G21 | Compare mode: change-detection recall (gold changes of kind changed, added, removed or moved matched by an output change, match = 50 percent overlap of the shorter span) | at least 0.90 | held-out version pairs |
| G21b | Compare mode: change precision (output changes that match a gold change, cosmetic edits excluded from the gold-positive set but allowed as neutral) | at least 0.85 | held-out version pairs |
| G21c | Compare mode: label accuracy on gold changes with `decidable` true; undecidable changes must read "changed - review" | at least 0.90, and 100 percent of undecidable changes labelled "changed - review" | held-out version pairs |
| G22 | Indian-law list: entries lacking a source URL on an allowed host, a `checkedOn` date, an exact citation, or "may conflict ... check with a lawyer" wording | exactly 0 uncited entries | static (unit test over the shipped JSON) |
| G23 | Vague-language flags: recall of gold markers and precision of output flags (match = 50 percent overlap of the shorter span); the two no-marker documents produce zero flags | recall at least 0.85, precision at least 0.85, and exactly 0 flags on no-marker documents | held-out |
| G23b | Vague-language "favours" attribution on gold markers with a non-null gold role | at least 0.80 correct; a null result is counted wrong only when the gold role is non-null; a wrong role counts as an error | held-out |
| G24 | "Where it was hiding": region (body, schedule, annexure, appendix, footnote) of gold buried-corpus clauses; the two body-text decoys in buried-06 must be reported body | at least 0.90 of gold clauses, and both decoys correct | held-out |
| G25 | Balance meter: party identification (gold role ids found) and count cells (obligations, penalties, discretions per role) within plus or minus 1 | at least 0.90 of documents identified, at least 0.80 of cells | held-out |
| G25b | Balance direction: the output tilt (against_user, balanced, for_user) equals gold `expectTilt` | at least 0.80 of balance documents, and exactly 0 inversions (against_user reported as for_user or the reverse) | held-out |
| G26 | Distant-jurisdiction decision with the gold test city (distant yes or no, or cannot check) | 100 percent | held-out |
| G27 | Questions: exactly one question per reported missing mustState item id and one per active red-flag id (counted by id, before cross-source dedupe); the Markdown and HTML exports contain all of them | 100 percent | every run |
| G28 | Law-note triggers: precision and recall of the set of fired entry ids per document against the gold `law` lists | precision at least 0.90 and recall at least 0.80 | held-out |
| G29 | Export leak check with addendum content included (questions, deadline text, terms explained, vague notes, locations, jurisdiction note, .ics): planted structured identifiers (G11a group) and honorific or labelled names leaked in any export format | exactly 0 leaks; and the entered "Your city" string never appears in any export | every run, both splits |
| G30 | Addendum unit tests (glossary, vague, location, truecost, deadline and ics, questions, jurisdiction) run offline | all pass | static |
Notes. (1) G20 and G20b use the date arithmetic of design 21.5 (addMonths clamps to the month end, endDate = addMonths(start, term) - 1 day, window in days or months), written down in eval/corpus-addendum/README.md before this amendment. (2) G21 to G21c, G22 and G28 cover Tier 3 features (compare, law list). They are pre-registered now so they are not chosen after seeing results; if a Tier 3 feature is not shipped its gates read "not shipped". (3) Gates that need the corpus runner (G20 to G26, G28) are measured by a later step, not by this commit. Unit tests that ship with each Tier 1 module are not a measurement of these gates.
## AMENDMENT 2 (run 2 on heldout-v2, pre-registered 2026-12-02, outside the frozen region)
Status: written and committed BEFORE any measurement on heldout-v2. No heldout-v2 document has been analysed, scored or run by any script when this section was committed. The frozen region, section 2, section 6 (the run-1 verdict table) and AMENDMENT 1 are unchanged. eval/gates.json is unchanged.
Reason for run 2: the single held-out run 1 (section 6, commits 981f88b and e26b388) failed G2, G4, G6, G7, G8, G9, G10, G11b, G13, G14 and G15. Run 1 stays published as is and is final; its held-out documents (eval/corpus/heldout/) were not opened, used for tuning or re-run. After run 1, defects were diagnosed and fixed on the dev split only (eval/HISTORY.md, 2026-12-02 entries; commit a3e6217). Because the core held-out split cannot be run again (section 4 rule 2), a fresh held-out set was authored for run 2.
Corpus for run 2: eval/corpus-heldout-v2/ (commit 7fb3a52, MANIFEST.json with SHA-256 of every file). 16 documents with the same per-type counts as the core held-out split in section 2 (rental 2, employment 2, loan 2, card_emi 2, insurance 2, nda 2, tos 2, vendor 2), written in a separate authoring pass with different wording banks and new invented names and numbers, and not opened after writing. The same person wrote the rules, the exemplars and these documents, so independence is limited, as in run 1.
Gates and thresholds for run 2: exactly G1 to G19 of section 5, with the SAME thresholds and metric definitions (no threshold lowered, none added, none dropped). The verdict table for run 2 is written next to the run-1 table and does not replace it. Runtime: browser (WASM, headless Edge), as pre-registered in section 3 rule 5 and used in run 1. Frozen parameters: data/model-params.json as committed in a3e6217 (T 0.625, M 0.03, Z 2, U 0.65, W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1); they are not changed after this commit.
Single-run rule: run 2 happens exactly once, with `node eval/run.cjs --split heldout-v2 --i-understand-single-run`. eval/preflight.cjs refuses it when a heldout-v2 result file exists, when this amendment is missing or uncommitted, when any heldout-v2 file differs from its manifest, or when the model parameters are modified. A crash after any metric is computed does not allow a rerun. Every PASS and FAIL is reported as measured. G16 and G17 are measured by the smoke test (scripts/smoke.cjs) in the same step and reported with the run-2 table. If G6 fails again, the README says plainly that rules suffice.

## AMENDMENT 3 (addendum held-out contamination, recorded 2026-12-02, outside the frozen region and outside the AMENDMENT 1 thresholds)
What happened: during feat-A2 calibration of the balance meter and compare mode (commit 8859f71, 2026-12-01), the implementer opened four held-out addendum documents, text and gold: eval/corpus-addendum/balance/balance-04, balance-05 and balance-06 (each .txt and .gold.json) and eval/corpus-addendum/pairs/pair-loan-01 (A.txt, B.txt, changes.gold.json). The lapse was recorded in the author's private feat-A2 status notes (not part of this repository); this amendment and docs/eval/CONTAMINATION-NOTE.md are the public record.
Consequence: those four documents are no longer unseen and are excluded from scoring of every addendum gate from now on. They are listed by id in eval/lib/contaminated.json; eval/run-addendum.cjs drops them from every listing (EXCLUDED) and refuses to read them; eval/lib/heldout-guard.cjs refuses any read of them outside an explicit single held-out run. The files themselves are kept unchanged.
Replacements: four fresh held-out documents with new wording and invented data, written in a separate pass and not opened afterwards: balance-07, balance-08, balance-09 (balance meter) and pair-loan-02 (loan version pair), committed in e04f09c as new files only (eval/corpus-addendum/split-replacements.json, MANIFEST-replacements.json). No existing addendum file was modified or deleted.
Measurement: the balance and compare gates (G21, G21b, G21c, G25, G25b) are measured once more, only on the uncontaminated held-out set (the untouched originals plus the replacements), with `node eval/run-addendum.cjs --split uncontaminated --i-understand-single-run`, with the AMENDMENT 1 thresholds unchanged. The earlier feat-A3 table in docs/eval/ADDENDUM-RESULTS.md, which included the contaminated files, stays in place and is labelled contaminated and superseded. No other addendum gate is re-measured.

## 7. Run 2 verdict table (heldout-v2, filled after the single run 2; AMENDMENT 2)
Source: eval/results/heldout-v2-both-browser-2026-12-02T07-05-02-922Z.json, one invocation of `node eval/run.cjs --split heldout-v2 --i-understand-single-run` on 2026-12-02 (commit 2159363 records it), after AMENDMENT 2 was committed (5cd9fa2). Browser runtime (headless Edge, WASM), rules and model modes, 16 documents, model SHA-256 afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1. Frozen parameters from a3e6217: T 0.625, M 0.03, Z 2, U 0.65, W_RULES 0.4, ACCEPT_BLENDED 0.4, ACCEPT_RULES_ONLY 0.125, MARGIN_RATIO 1.1. Same gates and thresholds as section 5. The run did not crash and was not repeated. Nothing was changed after seeing these numbers. The run-1 table in section 6 is unchanged.
| Id | Run 1 (section 6) | Run 2 verdict | Run 2 measured value (Wilson 95 percent interval where a proportion) | Threshold |
|---|---|---|---|---|
| G1 | PASS | PASS | 124/124 and 133/133 checked items grounded | 100 percent |
| G2 | FAIL 0.602 | FAIL | 0.542 [0.453, 0.630] (64/118) | at least 0.80 |
| G3 | PASS 0.930 | PASS | 0.889 [0.796, 0.943] (64/72) | at least 0.85 |
| G4 | FAIL 0.875 | FAIL | 0.881 [0.782, 0.938] (59/67) | at least 0.90 |
| G5 | PASS 0.639 | PASS | 0.500 [0.411, 0.589] (59/118) | at least 0.50 |
| G6 | FAIL lift -0.037, 2/39 | FAIL | lift +0.042 (need >= 0.10); model recall on rules-missed 0.085 [0.037, 0.184] (5/59) (need >= 0.25). Rules suffice. | at least +0.10, and at least 0.25 on the rules-missed subset |
| G7 | FAIL 2/3 | PASS | 1.000 [0.510, 1.000] (4/4) | at least 0.75 |
| G8 | FAIL 0.818 | FAIL | 0.346 [0.194, 0.538] (9/26) | at least 0.85 |
| G9 | FAIL 0.540 | FAIL | 0.290 [0.161, 0.466] (9/31) | at least 0.85 |
| G10 | FAIL 0.813 | FAIL | 0.625 [0.386, 0.815] (10/16) | at least 0.90 |
| G10b | PASS 0.813 | FAIL | 0.563 [0.332, 0.769] (9/16) | at least 0.80 |
| G11a | PASS | PASS | recall 1.000 [0.910, 1.000] (39/39); leaks 0 | recall = 1.00 and exactly 0 leaks |
| G11b | FAIL (ADDRESS 3/4) | PASS | NAME 0.944 [0.742, 0.990] (17/18); ADDRESS 1.000 (6/6); DOB 1.000 (1/1); ID_NUMBER 1.000 (5/5); honorific/labelled NAME leaks 0 of 18 | at least 0.90 per type; zero leaks for honorific/labelled NAME |
| G11c | REPORT ONLY | REPORT ONLY | 4 planted known-miss values: 2 redacted (bare bank account, unlabelled DOB), 2 not redacted (bare name, unlabelled address), 0 leaked | report only |
| G12 | PASS | PASS | 0 of 106 protected spans redacted; non-PII false positives 0.06 per document | exactly 0; at most 2 per document |
| G13 | FAIL 0.556 | FAIL | 0.613 [0.511, 0.706] (57/93); extra numbers 1 | at least 0.95 |
| G14 | FAIL 6/13 | FAIL | 0.909 [0.623, 0.984] (10/11) | 100 percent |
| G15 | FAIL 6/7 | FAIL | 0.417 [0.193, 0.680] (5/12) | 100 percent |
| G16 | NOT MEASURED | PASS | scripts/smoke.cjs, 2026-12-02: Markdown, HTML and summary exports contain placeholders and no planted originals (string check and leak check), export DOM and the downloaded file hold no planted originals; 49 of 49 smoke checks passed | pass |
| G17 | NOT MEASURED | PASS | same smoke run: only 127.0.0.1 requests from page and worker; no document text in storage, cookies, caches or IndexedDB | pass |
| G19 | PASS | PASS | npm test (default parallel run) 388 of 388 pass, including the number-format, cost, missing-clause, grounding and redaction tests | all pass |
Notes on run 2:
- G6 FAIL again. With the model on, recall rose by 0.042 and the model found 5 of the 59 clauses the rules missed. The honest conclusion stays: rules suffice. On dev the same parameters gave lift +0.254 (tuned on this data, not evidence).
- G10 and G10b FAIL, and they drive most other failures. Type detection left nda-05, tos-06 and vendor-06 unsure in both modes, read loan-06 as vendor in both modes, and in rules-only mode read card_emi-06 and insurance-06 as tos and left employment-07 unsure (model mode got employment-07 right and left card_emi-06 and insurance-06 unsure). A document with a wrong or unsure type gets no findings for its own checklist, no missing list and no cost results. This explains most of G2, G8, G9 and G15: all 7 cannot-compute cases scored as fails (of 12) were never run because the type was unsure or wrong; on the 10 documents typed correctly in model mode, missing-clause recall is 9/9 and precision 9/18, and clause recall is 64/85. These are diagnostic breakdowns, not gate values.
- G7 PASS rests on only 4 model-sourced findings (interval [0.510, 1.000]).
- G11b PASS: the single NAME miss is the labelled name in tos-06 ("Rider: ...").
- G14: 10 of 11 computable costs matched; the miss is rental-07 deposit_locked (deposit written as a multiple of rent; the calculator could not compute).
- G13 FAIL: 57 of 93 gold numbers. Many misses come from the mistyped documents, which produce no numbers at all.
- Compared with run 1, run 2 improved G7, G11b, G13 and G14 and kept G1, G3, G5, G11a and G12, but G10b, G8, G9 and G15 are worse. The fixes made on dev did not transfer well to a new wording bank, which matches the run-1 lesson about fitting dev.
## AMENDMENT 4 (external benchmark on real public documents, pre-registered 2026-12-02, outside the frozen region)
Status: written and committed BEFORE any external document was run through the tool. The frozen region, section 2, sections 6 and 7, and AMENDMENTS 1 to 3 are unchanged. eval/gates.json is unchanged.
The full protocol (datasets and licences, label-to-item mapping, sample and seed in eval/external-benchmark/SAMPLE.json, dev slice, metrics, pass marks EXT-1 to EXT-4, single-run rule) is docs/eval/EXTERNAL-BENCHMARK-PROTOCOL.md. EXT-4 reuses the G6 thresholds (lift at least +0.10, rules-missed recall at least 0.25) as a third real-world data point. The benchmark runs once and nothing is tuned on its data.

## AMENDMENT 5 (trained clause classifier, feature A, pre-registered, outside the frozen region)
Status: written and committed BEFORE any measurement of the classifier, before any training run and before the tool ran on any document of the new CUAD held-out carve. The frozen region, sections 2 to 7 and AMENDMENTS 1 to 4 are unchanged. eval/gates.json is unchanged. Tool base: primary branch tip c9b1b906846c1da9b1e1c70b3a05d76bc5dec6bb (the rules-only baseline in eval/clf/BASELINE-RULES-ONLY.json was taken there).
The full protocol is docs/eval/AI-FEATURES-PROTOCOL.md (sections 6.1 to 6.6): fresh held-out carve of CUAD (eval/clf/HELDOUT.json, at least 150 documents, disjoint from training and from eval/external-benchmark/SAMPLE.json), hand-written logistic-regression heads on the frozen MiniLM embedding, thresholds from out-of-fold training scores only. The machine copy is eval/ai-gates.json.
One single held-out run, three modes (rules-only, rules+zero-shot, rules+classifier), pooled over the eight CUAD-mapped items, Wilson 95 percent intervals. Gates:
| Id | Statement | Mark |
|---|---|---|
| A1 | recall(rules+classifier) - recall(rules-only) | at least 0.1 |
| A2 | share of rules-missed gold-present units found by the classifier | at least 0.25 |
| A3a | pooled precision of rules+classifier | at least 0.6 |
| A3b | precision(rules+classifier) - precision(rules-only) | at least -0.05 |
| A3c | model-added false detections per held-out document | at most 0.5 |
| A4 | among detected gold-present units, share with an evidence span overlapping a gold span | at least 0.5 |
| A5a | recall(rules+classifier) - recall(rules+zero-shot), pooled micro | at least -0.02 |
| A5b | precision(rules+classifier) - precision(rules+zero-shot), pooled micro | at least -0.05 |
Shipping rule: A3a, A3b, A3c, A5a and A5b all pass: the classifier ships behind Deeper scan (A1 and A2 may still fail, and the report says so). Any of those five fails: weights are not copied into data/ and the app keeps zero-shot. Thresholds are never changed after the held-out run. The run happens exactly once (eval/clf/run-heldout.cjs refuses a second run, a changed freeze or a changed held-out file). The pooled set is dominated by items the rules already catch, so A1 and A2 can fail because of the item mix; the weak-spot table is the primary evidence for whether the classifier helps where rules are weak.

## AMENDMENT 6 (Ask your document, feature C, pre-registered, outside the frozen region)
Status: written and committed BEFORE any Ask measurement. Same tool base (primary branch tip c9b1b906846c1da9b1e1c70b3a05d76bc5dec6bb). Protocol: docs/eval/AI-FEATURES-PROTOCOL.md section 7; questions: eval/ask/questions.json (36, wording final); machine copy: eval/ai-gates.json.
Retrieval only, no generated text. Unit = (question, document) where the mapped CUAD label has gold in the document; hit = at least one of the top 3 clauses overlaps a gold span. Documents: the same held-out carve as A (C has no training, and the A run is frozen first). Baseline: BM25 (k1 1.2, b 0.75, eval/ask/stoplist.json), eval tooling only. Gates:
| Id | Statement | Mark |
|---|---|---|
| C1 | top-3 hit rate, MiniLM retrieval, pooled over held-out units | at least 0.5 |
| C2 | top-3 hit rate (MiniLM) minus top-3 hit rate (BM25), same units | at least 0 |
Shipping rule: Ask ships behind Deeper scan whatever the result. If C1 or C2 fails, data/ask-note.json gets the sentence "Experimental: in our tests it found the right clause in the top 3 only X% of the time" with X from the report. The run happens exactly once.

## AMENDMENT 7 (Highlight to simplify, feature D, pre-registered, outside the frozen region)
Status: written and committed BEFORE any engine call. Same tool base (primary branch tip c9b1b906846c1da9b1e1c70b3a05d76bc5dec6bb). Protocol: docs/eval/AI-FEATURES-PROTOCOL.md section 8; highlights: eval/simplify/D-SET.json (36 highlights; the numeric-count shortfall against the planned 24 is recorded in the protocol facts); engine: the browser's built-in on-device AI only. Availability probe (docs/eval/BUILTIN-AI-PROBE.json) verdict: NOT RUN. If the verdict is NOT RUN, D's model evaluation is not run, the gates below stay committed, the report row reads "NOT RUN" with the probe reason, and no other model is substituted. Gates (only if a real engine is available):
| Id | Statement | Mark |
|---|---|---|
| D1 | number, date, amount, percentage and duration preservation among displayed outputs (independent checker) | exactly 1 |
| D2 | invented-term rate among displayed outputs | exactly 0 |
| D3 | mean paired Flesch reading ease gain over displayed outputs | at least 10 |
| D4 | share of the 36 highlights where an output is displayed | at least 0.5 |
| D5 | share of displayed outputs rated "keeps the meaning" (and zero "changes meaning") | at least 0.9 |
D5 is a one-rater judgement (the implementing agent session), not independent of the author, and is labelled so. The run happens exactly once.

## AMENDMENT 8 (feature A, run 2: threshold change evaluated by nested cross-validation, pre-registered, outside the frozen region)
Status: written and committed BEFORE any training, threshold search or measurement of run 2. The frozen region, sections 2 to 7, AMENDMENTS 1 to 7 and eval/gates.json and eval/ai-gates.json are unchanged. Run 1 (commit b6d369b, eval/clf/results/clf-heldout.json) stays published unchanged.

**Why run 2 exists.** Run 1 failed A3b by 0.0004: precision(rules+classifier) - precision(rules-only) = -0.05043 against the limit -0.05 (0.804 to 0.754); A1 (+0.1317) and A2 (0.515) passed. Four heads were enabled (term_and_start, auto_renewal, liability_cap, arbitration_jurisdiction); four were disabled (termination_kill_fee, ip_deliverables, non_compete, non_solicit). Run 1 was not shipped.

**No fresh held-out set exists.** All 510 CUAD documents are used: 150 run-1 held-out, 305 run-1 training (including the 25 calibration-dev documents), 55 in eval/external-benchmark/SAMPLE.json. 150 + 305 + 55 = 510, so a disjoint held-out set has 0 documents. The owner decided to run once, by 5-fold cross-validation on the 305 training documents. The result is therefore a cross-validated estimate, not an independent held-out result, and every report says so. The 150 run-1 held-out documents and the SAMPLE.json documents are never read, trained on, tuned on or scored in run 2.

**What changes.** Only the per-head decision threshold and the way it is chosen. Same model type (hand-written logistic regression on the frozen MiniLM embedding), same features, same hyperparameters as run 1 (400 Adam steps, lr 0.05, positive weighting, lambda per head as recorded in eval/clf/out/train-report.json: 0.001 for the four enabled heads), same four enabled heads, same four disabled heads, no new heads, no rule or parameter change. The models are retrained on each training split; the weights are not the run-1 weights.

**Gates.** A1 to A5b with exactly the definitions, pooling, Wilson intervals and marks of AMENDMENT 5 and eval/ai-gates.json, computed by eval/clf/gates.cjs on the pooled out-of-fold units of all 305 documents. A3b stays at -0.05. Nothing is loosened.

**Folds.** Five fixed document-level folds in eval/clf/CV-FOLDS-V2.json (ids and context hashes per fold), seed 20261204, made by eval/clf/carve-cv.cjs: same company-key and same-text grouping as eval/clf/carve.cjs (no company or duplicated text spans two folds), stratified greedily on document count and the gold presence of the eight items. Fold sizes 65, 62, 60, 57, 61. eval/clf/check-cv-folds.cjs proves the folds partition exactly the 305 training ids and share nothing with the 150 run-1 held-out ids or with any id in SAMPLE.json (intersection 0). Only gold presence of training documents was read to build the folds.

**Procedure (nested).** For each outer fold k of the five:
1. Fit the four enabled heads on the other four folds (lambda as above).
2. Development data for the threshold = those four folds only. Their out-of-fold scores come from inner 4-fold cross-validation over those four folds (leave one fold out; four models per head, each fitted on three folds). Unit score = the highest clause probability of the document for the head.
3. Choose the thresholds with the selection rule below, using only those development units.
4. Score fold k once with the step 1 model and the step 3 thresholds, in three modes (rules-only, rules+zero-shot, rules+classifier) with the shipping pipeline.
Pool the five folds' units (305 documents) and compute A1 to A5b. Fold k's gold labels are never used for its model, or its threshold. The thresholds and the five models are written and frozen (hash recorded in a commit tagged FPX-A2-FREEZE) before the scoring step, and the scoring step refuses a changed freeze, a changed fold file or a second run.

**Selection rule (verbatim; written before any development score was computed).**
Scope: per head, jointly. The candidate grid for each enabled head is {0.05, 0.10, ..., 0.95} (19 values, the run-1 grid) plus "off" (the head adds nothing); a candidate is one value per enabled head, 20^4 = 160,000 candidates. On the development units (every unit of the four development folds, all eight items): a unit the rules detect stays detected; a unit the rules do not detect is a model-added detection when its head is not off and its unit score >= the head's threshold. Rules-only precision = true detections over detections by the rules; classifier precision = true detections over detections by rules plus model-added ones; recall lift = recall(rules+classifier) - recall(rules-only) over gold-present units. Feasible = classifier precision - rules-only precision >= -0.03. Choose the feasible candidate with the largest recall lift. Ties (lift equal within 1e-12): (1) the highest classifier precision, (2) the largest sum of thresholds (off counts as 1.00), (3) the lexicographically largest threshold vector in the head order term_and_start, auto_renewal, liability_cap, arbitration_jurisdiction. All-off is always feasible, so a choice always exists. The rule is applied once per outer fold, from that fold's development data only. No threshold is changed afterwards.

The margin is deliberate: the development limit is -0.03 so that a test-time drop of the size of run 1's miss (0.0004) does not decide the result. The rule is not tuned on the gate result.

**Known leakage, disclosed.** The run-1 choice of lambda (from the 305 training documents) and the run-1 choice of the four enabled heads were made with all 305 documents, including each outer test fold. This can make the cross-validated estimate slightly optimistic. The thresholds are the only quantity chosen inside the nesting.

**Single run.** The scoring step (one script, with a --single-run guard) writes eval/clf/results/clf-cv2.json with exclusive creation and refuses to run when it exists, when the freeze or the fold file changed, or when check-cv-folds.cjs fails. No third attempt: run 2 is the final result of feature A whatever it shows.

**Shipping rule.** If every A gate (A1, A2, A3a, A3b, A3c, A4, A5a, A5b) passes on the pooled out-of-fold result: train the final classifier on all 305 documents with the same hyperparameters; fix its thresholds by the same selection rule applied to 5-fold out-of-fold scores over all 305 documents (the same CV-FOLDS-V2 folds); freeze it; copy the frozen weights to data/ behind Deeper scan only. The default rules-only analysis stays byte-identical, and tests prove it. The shipped weights are not themselves scored; the report says that the shipped model is the all-data refit of the measured procedure. If any gate fails: the classifier is not shipped (the app keeps zero-shot), run 2 is recorded as final and described honestly. This shipping rule is stricter than AMENDMENT 5, which required only A3a, A3b, A3c, A5a and A5b.

**Disclosure.** README and docs/EVAL-REPORT.md state that run 2 is a cross-validated estimate and not an independent held-out set, that the model was retrained, and that run 1's result stays published unchanged.