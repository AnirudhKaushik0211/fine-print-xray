# Addendum results (GATES.md AMENDMENT 1, gates G20 to G30)

Source: eval/results-addendum/addendum-all-2026-12-01T11-02-03-455Z.json, one invocation of `node eval/run-addendum.cjs --split all --i-understand-single-run` on 2026-12-01, run from commit d8c1580 (runner and Tier 3 law code). The AMENDMENT gates were committed in 308d15c before any addendum measurement. No threshold, corpus file (MANIFEST SHA-256 verified by the runner: all files match), split or gold value was changed after seeing results. Core held-out result, section 6 of GATES.md, eval/corpus, eval/gates.json, data/model-params.json and eval/results were not touched.

Mode: node, rules-only (no embedding model), real redaction, pipeline, addendum modules and report builders. Compare therefore used lexical alignment; the shipping UI blends in model similarity when the model is available, so G21 to G21c are "rules-only", not the shipping runtime. Document type is the detected type (no manual pick) for G20 to G25; for G27 and G29 a document the detector leaves "unsure" gets its gold type, as a user picking the type would. The addendum held-out set is small (3 to 20 instances per gate), so intervals are wide. Caveat from feat-A2: the implementer had seen balance-04, balance-05, balance-06 and pair-loan-01 before this run (nothing was tuned on them).

## Verdicts (held-out is the verdict of record; G20 needs dev and held-out; G27 and G29 cover both splits)
**Contaminated and superseded for G21, G21b, G21c, G25 and G25b.** This table was measured with balance-04, balance-05, balance-06 and pair-loan-01 included, four held-out documents the implementer had opened during feat-A2 calibration (GATES.md AMENDMENT 3). It is kept unchanged as the record of that run. For those five gates the verdict of record is the table in the section 'Uncontaminated re-measurement (2026-12-02)' at the end of this file. The other gates in this table did not use the four files and stand as measured.

| Id | Verdict | Measured | Threshold |
|---|---|---|---|
| G20 | PASS | held-out 3/3, dev 4/4 exact (end date and cancel-by) | 100 percent |
| G20b | PASS | held-out 2/2, dev 2/2 refused with the gold `missing` reason and no date | 100 percent |
| G21 | PASS | 1.000 [0.839, 1.000] (20/20 gold changes found) | at least 0.90 |
| G21b | PASS | 1.000 [0.845, 1.000] (21/21) | at least 0.85 |
| G21c | **FAIL** | decidable labels 0.846 [0.578, 0.957] (11/13) against at least 0.90; undecidable non-cosmetic changes read "changed - review" 5/7 against 100 percent | at least 0.90 and 100 percent |
| G22 | PASS | 5 entries, 0 uncited; test/law.test.cjs 11 of 11 | exactly 0 uncited |
| G23 | PASS | recall 9/9, precision 9/9, 0 flags on vague-07 and vague-08 | recall and precision at least 0.85, 0 no-marker flags |
| G23b | PASS | 3/3 (interval [0.439, 1.000], 3 instances) | at least 0.80 |
| G24 | PASS | 11/11 gold clauses, both buried-06 decoys read body | at least 0.90 and both decoys |
| G25 | **FAIL** | identified 2/3 (0.667); cells 12/18 (0.667) | identified at least 0.90, cells at least 0.80 |
| G25b | **FAIL** | tilt 2/3 (0.667); inversions 0 | at least 0.80 and 0 inversions |
| G26 | NOT MEASURED | the frozen corpus has no gold test city or distant decision | 100 percent |
| G27 | PASS | 38 documents, 0 id problems, 0 export gaps | 100 percent |
| G28 | NOT MEASURED | the frozen corpus has no gold `law` lists | precision 0.90, recall 0.80 |
| G29 | PASS | 38 documents, 166 export texts (Markdown, HTML, summary, copied questions, .ics): 0 planted-identifier leaks, entered city (Chennai) never exported; all planted values were redacted | exactly 0 |
| G30 | PASS | 94 of 94 over 8 test files | all pass |

## Failures, in detail

- G21c: pair-loan-01:c5 and pair-tos-01:c5 are gold "unfavourable" and decidable, but the rules read "changed - review" (2 of 13). The two undecidable moved clauses (pair-loan-01:c9, pair-tos-01:c8) are labelled "neutral" instead of "changed - review" (2 of 7). Metric definition fixed in the runner before the run: undecidable = gold `decidable` false and kind not cosmetic (cosmetic edits are neutral by the corpus README and design 21.10). Counting cosmetic edits as undecidable too, the literal figure is 5 of 13. Dev: decidable 14/17, undecidable 6/9 (dev, not evidence).
- G25 and G25b: all three misses come from balance-04, which the type detector leaves "unsure" (gold tos), so no parties or counts were produced (cannot compute). balance-05 and balance-06 matched on all cells and tilt. A user who picks the type would not hit this; the gate is scored on the detected type and fails.
- Type detection left deadline-05, deadline-07, deadline-09, deadline-11 and balance-04 "unsure". G20 and G20b still passed on those.
- G26 and G28: no gold exists in the frozen corpus, so no measurement was possible. The corpus was not extended after the amendment. The law triggers and jurisdiction logic are covered by unit tests only, which is not a measurement of these gates.
- Metric choices made before the run (runner header and code): compare precision excludes output changes of kind cosmetic and changes matching only a gold cosmetic edit; G29 plants synthetic identifiers (valid values taken from the core dev corpus pattern) into every document, because the addendum corpus holds no personal identifiers; G30 runs the eight named module test files at concurrency 1.

## Tier hide rule

Every feature's unit tests pass at validation (360 of 360 at concurrency 1). No feature is hidden. Gate failures are not a hide condition under the rule.

## Uncontaminated re-measurement (2026-12-02): balance and compare gates
Source: eval/results-addendum/addendum-uncontaminated-2026-12-02T07-06-17-681Z.json, one invocation of `node eval/run-addendum.cjs --split uncontaminated --i-understand-single-run` on 2026-12-02 (GATES.md AMENDMENT 3, committed in 5cd9fa2 before this run). Held-out set: the untouched originals (pair-rental-02, pair-tos-01) plus the fresh replacements (balance-07, balance-08, balance-09, pair-loan-02, commit e04f09c). Excluded, never read by the run: balance-04, balance-05, balance-06, pair-loan-01 (eval/lib/contaminated.json). Mode as before: node, rules-only, lexical compare alignment, detected document type. Thresholds are the AMENDMENT 1 thresholds, unchanged. The code is the current build (after the dev-only core fixes of a3e6217), not the feat-A3 build. Small set: 3 balance documents and 3 pairs, so intervals are wide.
| Id | Verdict | Measured | Threshold |
|---|---|---|---|
| G21 | PASS | 1.000 [0.839, 1.000] (20/20 gold changes found) | at least 0.90 |
| G21b | PASS | 1.000 [0.845, 1.000] (21/21) | at least 0.85 |
| G21c | **FAIL** | decidable labels 0.917 [0.646, 0.985] (11/12) passes the 0.90 part; undecidable non-cosmetic changes read "changed - review" 6/8 against 100 percent | at least 0.90, and 100 percent of undecidable changes labelled "changed - review" |
| G25 | PASS | identified 1.000 [0.439, 1.000] (3/3); cells 1.000 [0.824, 1.000] (18/18) | identified at least 0.90, cells at least 0.80 |
| G25b | PASS | 1.000 [0.439, 1.000] (3/3); inversions 0 | at least 0.80 and exactly 0 inversions |
Failures, in detail: G21c, pair-tos-01:c5 is gold unfavourable and decidable but reads "changed - review"; the two undecidable moved clauses pair-loan-02:c9 and pair-tos-01:c8 read "neutral" instead of "changed - review". The moved-clause mislabel is the same defect as in the feat-A3 run. G25 and G25b pass on 3 documents; with n = 3 the lower interval bound is 0.439, so this is weak evidence.
