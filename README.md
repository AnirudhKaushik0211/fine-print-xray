# Fine Print X-ray

Paste or upload a long agreement (rental, job offer, loan, card EMI, insurance, NDA, terms of service, vendor contract). The page first hides personal details, then shows what matters before you sign: clauses that deserve a second look, clauses that are missing, and what the wording costs you in rupees. Everything runs in your browser. There is no cloud model, no API key and no server that receives your document.

Live demo: https://anirudhkaushik0211.github.io/fine-print-xray/ (GitHub Pages, a static copy of this repository).

There are no users and no adoption. This is a portfolio project.

Not legal advice. The app says so on every screen. Law notes end with "check with a lawyer".

All sample documents (data/samples/) and all evaluation corpora (eval/corpus/, eval/corpus-heldout-v2/, eval/corpus-addendum/) are synthetic. Every person, company, address, phone number, email address (example.com, example.org and similar reserved domains), Aadhaar, PAN, card and account number in them is invented. Some identifiers are made to pass checksums (Verhoeff, Luhn) so the redaction can be tested; they do not belong to anyone.

## Screenshots

All screenshots use the bundled sample documents (invented people and numbers). They are produced by `node scripts/screenshots.cjs`, which also checks the DOM in the same run (see "Privacy").

| View | File |
|---|---|
| Redacted view, shown automatically right after upload | docs/screenshots/01-redacted-view.png |
| Results and the summary at the top (the "aha" view) | docs/screenshots/02-results-aha.png |
| Export preview (placeholders, leak check passed) | docs/screenshots/03-export-preview.png |
| Balance meter | docs/screenshots/04-balance-meter.png |
| Renewal deadline card with "Add to calendar (.ics)" | docs/screenshots/05-deadline-ics.png |
| Compare two versions | docs/screenshots/06-compare-view.png |
| Ask your document | docs/screenshots/07-ask-document.png |
| Simplify panel (stub engine) | docs/screenshots/08-simplify-panel.png |

![Redacted view](docs/screenshots/01-redacted-view.png)
![Results and aha view](docs/screenshots/02-results-aha.png)
![Export preview](docs/screenshots/03-export-preview.png)
![Balance meter](docs/screenshots/04-balance-meter.png)
![Deadline and calendar card](docs/screenshots/05-deadline-ics.png)
![Compare two versions](docs/screenshots/06-compare-view.png)

The deadline screenshot uses the bundled sample "Rental with a renewal date" (data/samples/rental_renewal.txt, invented parties in Pune), chosen from the sample list. It commences on 1 May 2026 for 11 months and needs 30 days notice before expiry, so the card shows "Cancel by 1 Mar 2027" and the downloaded .ics is an all-day event on that date. This sample is not part of any evaluation set.

## Flow

1. Paste text or choose a .txt, .pdf or .docx file.
2. The page redacts personal details at once and shows the redacted document. This is the default view (`#doc-view` has `data-view="redacted"`). A banner counts what was hidden. "Show original" is an explicit toggle for the document pane only; it never feeds analysis or export.
3. The analysis runs on the redacted text. Results appear in tabs: Checklist, Costs, Balance, Wording and terms, Questions, Law notes, Changes (compare) and Export.
4. Pick or confirm the document type if the detector is unsure. When the type is unsure the app says so and does not guess a checklist.
5. Export a Markdown, HTML or short summary report. A leak check runs on the exact string before the Download, Copy and Print buttons are enabled.

## What it does

- **Clauses to look at.** Each document type has a checklist (rental, employment, loan, card EMI, insurance, NDA, terms of service, vendor). Each finding quotes the document.
- **Missing clauses.** Items a document of this type normally states and this one does not are listed as "Not stated", with a plain-words reason to ask about it.
- **True cost card.** Where the document gives enough inputs, the app works out a rupee figure beside the headline figure and shows the formula and every input. If an input is missing it says "cannot compute" and names what is missing. It does not guess.
- **Jargon decoder.** About 50 legal and finance terms (for example "indemnify", "lock-in", "foreclosure") get a plain-words tooltip inside quotes and a "Terms explained" list.
- **Vague language.** Words such as "reasonable", "sole discretion", "from time to time" and "as may be decided" are flagged, with who the vagueness favours when that can be read from the text.
- **Where it was hiding.** Each finding says where it sits: body, schedule, annexure, appendix or footnote. The summary calls out a clause buried outside the body.
- **Deadlines and .ics.** From a start date, a term and a notice period, the app computes the cancel-by date and offers an iCalendar reminder file. The file is built on your device and passes the same personal-details check as the exports.
- **Questions to ask.** One question per missing item and per red flag, in the Questions tab and in the exports. The top three go into the summary.
- **IP and confidentiality overreach.** Assignment of everything you make, perpetual or worldwide licences to your content, one-sided confidentiality and similar wording are flagged.
- **Jurisdiction.** An exclusive-court or arbitration-seat clause is read. If you type your city (kept in the page, never saved or exported) the app says whether the forum is far from you.
- **Balance meter.** Parties are detected from the document. For each party the app counts obligations, penalties and discretions, shows a meter per party and a tilt line (against you, balanced, for you). You choose "Your side".
- **Indemnity and liability flags.** One-sided indemnity and missing or one-sided liability caps are flagged inside the Balance tab.
- **Compare two versions.** Load a second version. Both are redacted the same way (same name gets the same placeholder). Changes are matched clause by clause. A label such as favourable or unfavourable appears only where a checklist rule decides it. Otherwise the change reads "changed - review". Moved clauses are shown as changes.
- **Indian-law notes.** Five curated notes (Indian Contract Act sections 27 and 74, Consumer Protection Act 2019 section 2(46), two RBI circulars on key facts statements and penal charges). Each entry has an exact citation, a primary-source link and a "checked on" date in data/law/india-redflags.json, and a unit test fails if one is missing. Wording is "may conflict with ... check with a lawyer". The notes do not say a clause is void or illegal.

## Rules, and the embedding model: why both exist

The core is keyword and pattern rules, written per document type. They are fast, explainable and work with no model. Beside them sits an optional in-browser sentence-embedding model (all-MiniLM-L6-v2, quantised, run in a worker with WebAssembly). Its job was to catch clauses whose wording the rules miss. It is off by default and available as an opt-in **Deeper scan** (see below).

The evaluation below shows it did not do that reliably. The gate for model lift (G6) failed in both held-out runs, so the honest conclusion is that rules suffice. The model was tested three times: two held-out runs (lift -0.037 and +0.042) and the real-contract benchmark (lift +0.056, 19 of 91 rules-missed clauses recovered). It gave small gains, below the pre-registered marks every time, so **rules-only is the default** and the model is an opt-in **Deeper scan**.

**Deeper scan** is a checkbox, off by default. Nothing about the model is downloaded or started until you tick it. Ticking it loads the model from the same site as the page (about 46 MB, with progress shown) and re-runs the analysis with rules plus model; unticking returns to the rules-only results, which are identical to what the evaluations call rules-only. On the real-contract benchmark it helped most on liability caps (recall 0.64 to 0.89), unilateral changes in terms of service (0.50 to 0.61) and the NDA confidentiality term (0.54 to 0.69), at some cost in precision, so it may add false flags. The choice is not saved between visits. If the model files cannot load, the page stays rules-only and a banner says "Rules only" and why. The decision was recorded in the author's private planning notes, which are not part of this repository.

## Quotes are verbatim by construction

Every finding is a pair of character offsets into the redacted text. The quote shown is that text sliced at those offsets, never text a model wrote. Findings are only created through one function that checks bounds and slice equality, and the evaluation checks it again (G1: 100 percent on every run).

## Cost maths

All arithmetic is plain integer-paise or percent maths on numbers extracted from the document (Indian formats such as 1,50,000, Rs. 2.5 lakh and crore are parsed). Each result prints its formula. Examples from js/analysis/cost.js:

- Notice buy-out: N x CTC / 12.
- Rent over 36 months: sum over 36 months of rent x (1 + e/100)^floor((month - 1) / interval).
- Deposit locked: multiple x rent.
- Effective annual rate: EAR = (1 + i)^12 - 1.
- Cost of closing a loan early: prepayment % x outstanding principal.
- Insurance co-payment on a sample claim: co-pay % x claim.
- Cost of missing a renewal window: the renewal fee, and the months it covers.
- Exit cost for a rental: the sum of the exit terms the clause names, or 0 after the lock-in.

If any input is missing the result is "cannot compute" with the reason.

## Export redaction and the leak check

Exports are built from the redacted text only, so originals are never in the string. As a second line of defence, a leak check scans the final string for every detected original value (and for structured identifier patterns) and blocks Download, Copy, Print and the calendar file if anything matches. The same check covers the questions, deadline text, terms explained, locations and the .ics file. The city you type for the jurisdiction check is never written into any export.

Redaction recall is not perfect. See Limitations.

## Evaluation
Note, 2026-12-02: the rules changed after an informal field test on 21 real public documents (see [docs/FIELD-TEST-SUMMARY.md](docs/FIELD-TEST-SUMMARY.md)). The evaluation results below were measured on the earlier version (commit 9626068). They were not re-measured on the changed rules, and the held-out sets were not run again.

Note, 2026-12-03: the rules-only behaviour changed again after the evaluation, in the commit that follows 0fbd170. The loan and card checklists now read a stated interest rate printed per month ("1% a month"), and their found text says "a year" or "a month" after the rate. When a name is detected before a "residing at" style marker inside a PIN-code address, the name and the address are now redacted separately. The evaluation results below were measured on the earlier version (commit 9626068, plus the field-test changes in the note above). No held-out set was run again, and no frozen region, gate, result or corpus was edited. The current rules-only hashes are in eval/clf/BASELINE-RULES-ONLY-CURRENT.json; the P0 baseline file is unchanged.

Note, 2026-12-03 (second note of the day): three field-test bugs left over from the earlier fix rounds were fixed (branch fix/b5-b7). (B5) A finding quote that is a page header, footer or boilerplate line (a line with two or more pipes, a bare link, a page number, a template banner) is no longer shown, and a bare heading ("Voluntary Co-pay III(10)", "7 Waiting period") is no longer shown when the same item has a body clause; a heading that is the only evidence for an item is kept, and a label row that carries a figure ("Annual Percentage Rate (APR) (%) 68.40%") is not treated as a heading. In the model stage a low or medium confidence match must contain a term of the item's keyword family (its title words and the keywords of its number specs), a low confidence match that would be the only finding for an item is dropped so the item stays on the missing list, and a boilerplate line is never a model finding; high confidence model matches are exempt from the term test because they are the paraphrases the keyword family cannot see. (B6) The insurance waiting-period item gained two rules ("until the expiry of 36 months of continuous coverage", "pre-existing diseases: covered after 48 months") and may now show up to five clauses, so the long pre-existing and specified-illness waits are shown next to the 30-day initial wait. (B7) Compare lists the changes that involve a figure (a rate, fee, amount, duration or date that differs, or an added or removed clause that states one) first, each with its "Numbers changed: 3.35% -> 3.75%" line; all changes stay in the list and the labels are unchanged. The rules-only snapshot changed for the 10 insurance documents in the corpora and samples because the stored checklist changed; no document gained or lost a finding or a not-found item on the corpora (checked by comparing findings before and after). The model-stage filter was tested with unit tests on synthetic candidates only; no model run was repeated and no held-out set was run again. No frozen region, gate, result file, corpus, gold file, classifier code, weights or model file was edited, and eval/clf/BASELINE-RULES-ONLY.json is unchanged; the per-document old and new hashes are in eval/clf/BASELINE-RULES-ONLY-CURRENT.json.

The gates were written down and frozen before any measurement (docs/eval/GATES.md). The corpus is eight document types of invented documents, split into dev (tuned on, not evidence) and held-out (measured once). The same person wrote the rules and the documents, so independence is limited. Held-out sets are 16 documents with about 110 to 120 gold clauses, so every interval is wide.

### Run 1: core held-out split, 2026-12-01

Source: docs/eval/GATES.md section 6. Browser runtime, rules and model modes, 16 documents.

| Id | Metric | Result | Threshold | Verdict |
|---|---|---|---|---|
| G1 | Spans grounded | 143/143 and 122/122 | 100 percent | PASS |
| G2 | Clause recall, model mode | 0.602 (65/108) | 0.80 | FAIL |
| G3 | Clause precision, model mode | 0.930 (66/71) | 0.85 | PASS |
| G4 | Clause precision, rules mode | 0.875 (70/80) | 0.90 | FAIL |
| G5 | Clause recall, rules mode | 0.639 (69/108) | 0.50 | PASS |
| G6 | Model lift / recall on rules-missed | -0.037; 2/39 | +0.10; 0.25 | FAIL |
| G7 | Precision of model-sourced findings | 0.667 (2/3) | 0.75 | FAIL |
| G8 | Missing-clause recall | 0.818 (27/33) | 0.85 | FAIL |
| G9 | Missing-clause precision | 0.540 (27/50) | 0.85 | FAIL |
| G10 | Document type accuracy, blended | 0.813 (13/16) | 0.90 | FAIL |
| G10b | Document type accuracy, rules only | 0.813 (13/16) | 0.80 | PASS |
| G11a | Structured PII recall, leaks | 1.000 (53/53), 0 leaks | 1.00 and 0 | PASS |
| G11b | Heuristic PII per type | ADDRESS 0.750 (3/4); NAME, DOB, ID_NUMBER 1.000 | 0.90 each | FAIL |
| G11c | Known-miss group | 7 planted, 2 redacted, 0 leaked | report only | REPORT ONLY |
| G12 | Protected spans redacted; false positives | 0 of 96; 0.19 per document | 0; at most 2 | PASS |
| G13 | Number extraction | 0.556 (50/90) | 0.95 | FAIL |
| G14 | Cost exact match | 0.462 (6/13) | 100 percent | FAIL |
| G15 | Cannot-compute refused | 0.857 (6/7) | 100 percent | FAIL |
| G16 | Export placeholders, no originals | not measured in run 1 | pass | NOT MEASURED |
| G17 | Privacy smoke test | not measured in run 1 | pass | NOT MEASURED |
| G19 | Unit tests | pass | all pass | PASS |

### Run 2: fresh held-out set heldout-v2, 2026-12-02

Source: docs/eval/GATES.md section 7. Same thresholds. Browser runtime, rules and model modes, 16 documents.

| Id | Metric | Result | Threshold | Verdict |
|---|---|---|---|---|
| G1 | Spans grounded | 124/124 and 133/133 | 100 percent | PASS |
| G2 | Clause recall, model mode | 0.542 (64/118) | 0.80 | FAIL |
| G3 | Clause precision, model mode | 0.889 (64/72) | 0.85 | PASS |
| G4 | Clause precision, rules mode | 0.881 (59/67) | 0.90 | FAIL |
| G5 | Clause recall, rules mode | 0.500 (59/118) | 0.50 | PASS |
| G6 | Model lift / recall on rules-missed | +0.042; 5/59 | +0.10; 0.25 | FAIL |
| G7 | Precision of model-sourced findings | 1.000 (4/4) | 0.75 | PASS |
| G8 | Missing-clause recall | 0.346 (9/26) | 0.85 | FAIL |
| G9 | Missing-clause precision | 0.290 (9/31) | 0.85 | FAIL |
| G10 | Document type accuracy, blended | 0.625 (10/16) | 0.90 | FAIL |
| G10b | Document type accuracy, rules only | 0.563 (9/16) | 0.80 | FAIL |
| G11a | Structured PII recall, leaks | 1.000 (39/39), 0 leaks | 1.00 and 0 | PASS |
| G11b | Heuristic PII per type | NAME 0.944 (17/18); ADDRESS, DOB, ID_NUMBER 1.000 | 0.90 each | PASS |
| G11c | Known-miss group | 4 planted, 2 redacted, 0 leaked | report only | REPORT ONLY |
| G12 | Protected spans redacted; false positives | 0 of 106; 0.06 per document | 0; at most 2 | PASS |
| G13 | Number extraction | 0.613 (57/93) | 0.95 | FAIL |
| G14 | Cost exact match | 0.909 (10/11) | 100 percent | FAIL |
| G15 | Cannot-compute refused | 0.417 (5/12) | 100 percent | FAIL |
| G16 | Export placeholders, no originals | smoke test, 49/49 checks | pass | PASS |
| G17 | Privacy smoke test | smoke test, same run | pass | PASS |
| G19 | Unit tests | 388/388 | all pass | PASS |

### What changed between run 1 and run 2

- After run 1, defects were diagnosed and fixed on the dev split only (numbers, cost inputs, missing-clause wording, document type, address detection, the model z-gate; eval/HISTORY.md, commit a3e6217). The model parameters were re-tuned on dev as well.
- Run 1's held-out documents could not be reused without breaking the "measured once" rule, so a new held-out set (heldout-v2, 16 documents, same count per type, new wording and invented data) was written and left unopened. Run 2 was measured once on it.
- The thresholds are identical. None was lowered, added or dropped. The run-1 table is published unchanged.
- Result: G7 and G11b moved from fail to pass, and G13 and G14 improved but still fail. Type detection got worse (G10b went from 0.813 to 0.563 and now fails too), which also pulled down G8, G9 and G15. The dev-only fixes did not transfer well to new wording. This repeats the run-1 lesson that dev numbers are fitted.
- G6 failed again. Rules suffice: the in-browser model does not make results more complete on unseen documents. Run 2 lift was +0.042 and the model found 5 of 59 clauses the rules missed.

Of the eleven core gates that failed in run 1 (G2, G4, G6, G7, G8, G9, G10, G11b, G13, G14, G15), nine still fail in run 2 (G7 and G11b now pass; G10b is a new failure). Most of the loss comes from document type detection: a document with an unsure or wrong type gets no checklist, no missing list and no costs. Treat the clause results as a working prototype, not a validated detector.

### Addendum features

The addendum features had their own gates (G20 to G30) written before measurement (GATES.md AMENDMENT 1). Source: docs/eval/ADDENDUM-RESULTS.md. Rules-only node mode, small sets (3 to 20 instances per gate).

| Gate | Result | Verdict |
|---|---|---|
| G20 deadline dates | held-out 3/3, dev 4/4 | PASS |
| G20b deadline cannot-compute | 2/2 and 2/2 | PASS |
| G22 law notes all cited | 5 entries, 0 uncited | PASS |
| G23 vague-language recall and precision | 9/9 and 9/9, 0 flags on no-marker documents | PASS |
| G23b who the vagueness favours | 3/3 | PASS |
| G24 where it was hiding | 11/11, both decoys correct | PASS |
| G27 questions complete | 38 documents, 0 problems | PASS |
| G29 export leak check with addendum content | 0 leaks, entered city never exported | PASS |
| G30 addendum unit tests | 94/94 | PASS |
| G26 distant jurisdiction | no gold in the frozen corpus | NOT MEASURED |
| G28 law-note triggers | no gold in the frozen corpus | NOT MEASURED |

Balance and compare gates are in the next section, because some of their documents were contaminated.

## Held-out contamination

During calibration of the balance meter and the compare mode (step feat-A2, commit 8859f71, 2026-12-01), the implementer opened four documents from the addendum held-out set, text and gold: balance-04, balance-05 and balance-06 (eval/corpus-addendum/balance/) and pair-loan-01 (eval/corpus-addendum/pairs/). Nothing was tuned on them, but they were no longer unseen, so results that include them are not clean held-out evidence.

What was done about it (recorded in docs/eval/GATES.md, AMENDMENT 3):

- The four files are kept unchanged and are excluded from scoring. They are listed in eval/lib/contaminated.json, eval/run-addendum.cjs drops them from every listing, and eval/lib/heldout-guard.cjs refuses to read them, like every other held-out file, unless a runner is started in its explicit single-run held-out mode. Tuning and calibration scripts install that guard, and test/heldout-guard.test.cjs shows that a tuning script is refused.
- Four fresh replacements were written in a separate pass with new wording and invented data and not opened afterwards: balance-07, balance-08, balance-09 and pair-loan-02 (commit e04f09c, new files only).
- The balance and compare gates were measured once more, only on the uncontaminated held-out set (the untouched originals plus the replacements), with the thresholds unchanged. Results: G21 PASS (20/20), G21b PASS (21/21), G21c FAIL (decidable labels 11/12; undecidable moved clauses labelled "neutral" in 2 of 8 cases instead of "changed - review"), G25 PASS (3/3 documents identified, 18/18 cells), G25b PASS (3/3, no inversions). With only 3 balance documents and 3 pairs, these passes are weak evidence.
- The earlier table in docs/eval/ADDENDUM-RESULTS.md, measured with the four files included, stays in place and is labelled contaminated and superseded for those five gates.

## Does the in-browser model help? Rules suffice

The embedding model (vendored all-MiniLM-L6-v2, run in the browser, no key and no network) was meant to find clauses that the keyword rules miss. On held-out data it did not. Gate G6 needs a recall lift of at least +0.10 and at least 0.25 recall on the clauses the rules miss.

- Run 1 (core held-out split, 16 documents): lift -0.037, 2 of 39 rules-missed clauses found. FAIL.
- Run 2 (fresh heldout-v2 set, 16 documents, after dev-only fixes): lift +0.042, 5 of 59 rules-missed clauses found. FAIL.

On dev data the same parameters gave large lifts (+0.254 for run 2), which shows the tuning fitted the dev documents. The honest conclusion is that rules suffice: the app works without the model, the rules-only mode is the fallback the gates were designed around, and turning the model on does not make results more complete on unseen documents. Full tables: docs/eval/GATES.md, sections 6 and 7.

## Real-contract benchmark

One pre-registered run on public real contracts (CUAD, ContractNLI) and terms of service (CLAUDETTE): 8 of 9 pass marks met, the model-lift mark (EXT-4) failed with lift +0.056. Recall 0.74 to 0.79, CUAD precision 0.78. Datasets are not in the repo. Details, licences and misses: [docs/eval/REAL-CONTRACT-BENCHMARK.md](docs/eval/REAL-CONTRACT-BENCHMARK.md).

## AI features: classifier, Ask your document, Highlight to simplify

Three features were added on top of the rules, each with gates written before any measurement (docs/eval/GATES.md AMENDMENTS 5, 6 and 7, committed before any run). Each held-out runner ran exactly once, on the CUAD-derived held-out carve (150 contracts, sha256 051e61a0...), with the shipping runtime (headless Edge, WASM, all-MiniLM-L6-v2). Results files: eval/clf/results/clf-heldout.json, eval/ask/results/ask-heldout.json, eval/simplify/results/d-result.json. The numbers below are copied from those files.

### A. Trained clause classifier (run 1; does not ship, see run 2 below)

A small logistic head per clause type sits on the MiniLM sentence vectors and adds findings the rules missed. Four heads trained (vendor term and start, auto-renewal, liability cap, arbitration and jurisdiction); four were disabled at training time (vendor termination kill fee, vendor IP deliverables, employment non-compete, employment non-solicit). Held-out: 150 documents, 1,200 units, 524 where the gold label is present.

| Gate | Measured | Pre-registered mark | Verdict |
|---|---|---|---|
| A1 recall lift over rules-only | +0.132 | at least +0.10 | PASS |
| A2 share of rules-missed units found | 0.515 (69/134) | at least 0.25 | PASS |
| A3a precision, rules + classifier | 0.754 (459/609) | at least 0.60 | PASS |
| A3b precision change vs rules-only | -0.0504 | at least -0.05 | FAIL (by 0.0004) |
| A3c model-added false detections per document | 0.367 | at most 0.5 | PASS |
| A4 evidence span overlaps a gold span | 0.664 (305/459) | at least 0.5 | PASS |
| A5a recall vs rules + zero-shot | +0.057 | at least -0.02 | PASS |
| A5b precision vs rules + zero-shot | -0.033 | at least -0.05 | PASS |

Pooled recall: rules-only 0.744 (390/524), rules + zero-shot 0.819, rules + classifier 0.876 (459/524, Wilson 95 percent 0.845 to 0.901). Pooled precision: 0.804, 0.787, 0.754. Because A3b failed, the pre-registered rule says the classifier does not ship: data/clf-weights.json stays a zero-head file (112 bytes) and the app behaves as before. The candidate weights (eval/clf/out/clf-weights.candidate.json, 11,689 bytes) are not served. The result is a near miss that was not rescued by changing the mark.

Per category (recall and precision, rules-only then rules + classifier; Wilson intervals are in the results file):

| Category | Gold-present units | Recall rules, clf | Precision rules, clf | Note |
|---|---|---|---|---|
| vendor / term and start | 134 | 0.903, 1.000 | 0.976, 0.899 | |
| vendor / liability cap | 71 | 0.676, 0.986 | 0.727, 0.686 | weak spot |
| vendor / arbitration and jurisdiction | 123 | 0.821, 1.000 | 0.953, 0.848 | weak label mapping |
| vendor / auto-renewal | 52 | 0.654, 0.788 | 0.919, 0.854 | |
| vendor / IP deliverables | 34 | 0.559, 0.559 | 0.679, 0.679 | weak spot, head disabled |
| vendor / termination kill fee | 55 | 0.800, 0.800 | 0.484, 0.478 | weak spot, weak label mapping, head disabled |
| employment / non-compete | 33 | 0.333, 0.394 | 0.550, 0.591 | weak spot, head disabled |
| employment / non-solicit | 22 | 0.545, 0.682 | 0.923, 0.652 | weak spot, head disabled |

No category is labelled INCONCLUSIVE by the runner (the smallest has 22 gold-present units), but the intervals for the four weak spots are wide (for example non-compete rules recall 0.333, interval 0.198 to 0.504). The recall gains concentrate in liability cap and arbitration; the precision cost is spread over all four active heads.


#### A, run 2 (threshold follow-up, AMENDMENT 8): still does not ship
Run 1 missed A3b by 0.0004, so one follow-up was pre-registered (docs/eval/GATES.md AMENDMENT 8, committed before any training or measurement) and run once. Run 1 above stays published unchanged.

What changed: only the per-head decision threshold and the way it is chosen. Same model type, features, hyperparameters, enabled heads and gate definitions and limits. The models were retrained on each training split, so the weights are not the run-1 weights. Dev rule (written first): per head, thresholds are searched on development data only, on a grid of 0.05 to 0.95 plus "off"; a candidate is feasible when development precision drops by at most 0.03 against rules-only, and the feasible candidate with the largest recall lift is chosen. The development margin (-0.03) is stricter than the gate (-0.05) on purpose, and the rule was not tuned on the gate result.

Disjointness, and what run 2 is not: no fresh CUAD documents exist (150 held-out + 305 training + 55 benchmark sample = 510). Run 2 is therefore **not an independent held-out set**. It is a pooled out-of-fold estimate from 5-fold nested cross-validation over the 305 training documents (2,440 units, 1,129 with the gold label present). Each outer fold was scored once with a model and thresholds that never saw that fold; the folds share no company or duplicated text (check-cv-folds: intersection 0). The 150 run-1 held-out documents and the benchmark sample were not read. Known leakage: the run-1 choices of lambda and of the four enabled heads used all 305 documents, so the estimate may be slightly optimistic. A single-run guard (lock file, exclusive result file, frozen-hash checks) enforced one run; there is no third attempt.

| Gate | Mark | Run 1 (150 held-out docs) | Run 2 (305 docs, out-of-fold) |
|---|---|---|---|
| A1 recall lift over rules-only | at least +0.10 | +0.1317 PASS | +0.1559 PASS |
| A2 share of rules-missed units found | at least 0.25 | 0.5149 PASS | 0.5733 PASS |
| A3a precision, rules + classifier | at least 0.60 | 0.7537 PASS | 0.7521 PASS |
| A3b precision change vs rules-only | at least -0.05 | -0.0504 FAIL (by 0.0004) | -0.0562 FAIL (by 0.0062) |
| A3c model-added false detections per document | at most 0.50 | 0.3667 PASS | 0.4393 PASS |
| A4 evidence span overlaps a gold span | at least 0.50 | 0.6645 PASS | 0.6553 PASS |
| A5a recall vs rules + zero-shot | at least -0.02 | +0.0573 PASS | +0.0833 PASS |
| A5b precision vs rules + zero-shot | at least -0.05 | -0.0335 PASS | -0.0239 PASS |

Run 2 pooled recall: rules-only 0.728, rules + zero-shot 0.801, rules + classifier 0.884. Pooled precision: 0.808, 0.776, 0.752. Verdict: A3b failed again, now by more, so the pre-registered rule says the classifier does not ship and run 2 is final. Changing the threshold bought recall (+0.156 against +0.132) but not precision: the development limit of -0.03 did not carry over to the out-of-fold test, where precision fell by 0.0562. The app keeps its zero-shot behaviour. No product code changed: data/clf-weights.json is still the 112-byte zero-head file. Verdict table: docs/eval/CLF-RUN2-VERDICT.md; raw result: eval/clf/results/clf-cv2.json.

### C. Ask your document (ships behind Deeper scan, with a caveat)

Ask embeds a typed question with MiniLM and quotes the 1 to 3 closest clauses of the redacted document, with a Strong, Possible or Weak label. It writes no answer text. Held-out: the 36 pre-registered CUAD question types over 150 documents, 5,400 units, 1,455 with the gold clause present.

| Measure | MiniLM | BM25 (keyword baseline) |
|---|---|---|
| Top-3 hit rate | 0.491 (715/1,455), Wilson 0.466 to 0.517 | 0.338 (492/1,455), Wilson 0.314 to 0.363 |
| Top-1 hit rate | 0.302 (439/1,455) | 0.208 (302/1,455) |

McNemar on top-3, paired: 348 units only MiniLM hit, 125 only BM25, 367 both, 615 neither; p = 2.2e-25. C2 (MiniLM minus BM25 at least 0) passes with +0.153. C1 (top-3 hit rate at least 0.5) fails at 0.491. The pre-registered shipping rule says Ask still ships behind Deeper scan, and data/ask-note.json carries the caveat that is shown above the question box: "Experimental: in our tests it found the right clause in the top 3 only 49% of the time". Exclusivity scored 0 of 55 for both methods. Questions that name an unusual concept, and units where no clause exists, are where it does worst: with a similarity floor of 0.25, 437 of 3,945 gold-absent units (11.1 percent) still return a match under the floor, and 15 of 1,455 gold-present units (1.0 percent) fall below it.

After a live-site test, the Ask view got a display floor of 0.35 (the pre-registered Possible threshold): below it the tab says "No close match in this document", and results are labelled Close wording or Loose wording instead of Strong, Possible or Weak. Quotes are widened to the whole sentence and bare headings are skipped. A later display change (2026-12-03): "Close wording" is shown only at a score of 0.50 or more (a label floor picked on the dev documents by a rule written beforehand), every result says "may not answer your question", page headers, footers, link-only lines and page numbers are skipped, and Ask always quotes the redacted text, even while Show original is on. This changes only what is shown. The measured numbers above come from the unchanged ranking and were not re-measured; the display floor itself was not evaluated on the held-out set. It was picked on the dev documents; there it hides about a quarter of the questions the document cannot answer and about 4 percent of the correct hits, so some unanswerable questions still show loose matches.

### D. Highlight to simplify (code and safeguards only; evaluation NOT RUN)

The user highlights text in the redacted view; the page retrieves jargon definitions from the existing glossary and asks the browser's built-in AI (Prompt API LanguageModel, else Rewriter) to restate the passage in plain words. Only redacted text is sent, nothing leaves the device, one session per click, 30 second limit. Safeguards run on every output before it is shown: numbers, dates, amounts, percentages and durations must be preserved, no invented defined terms, a length bound, and a fixed label "AI simplification - check against the original. Not legal advice." These have 49 unit tests (test/simplify-safeguards.test.cjs, simplify-service.test.cjs, simplify-view-eval.test.cjs, all pass), using a fake engine.

The pre-registered evaluation (D1 to D5 in AMENDMENT 7) is **NOT RUN**. The availability probe (docs/eval/BUILTIN-AI-PROBE.json) found no built-in model in Chrome or Edge on the author's machine, in default or AI-flags-enabled configurations (LanguageModel, Rewriter and Summarizer all "unavailable"). No other model was substituted. The unit tests are the only evidence for D; nobody has measured output quality. The feature shows its own "needs a recent Chrome or Edge with that feature turned on" note and does nothing otherwise.

### Size added

First visit with Deeper scan off: about 1.2 MB in 86 files. The figure is rounded on purpose so that small edits do not make it wrong; run scripts/measure-firstload.cjs for the exact byte count of the current files (it counts each file as the site serves it, with LF line endings; the same script gave 1,174,801 for the previous release, which is the size GitHub Pages reports for those 86 files. An older figure of 1,189,824 bytes came from a Windows checkout with CRLF line endings and matched neither. The 1,082,248 figure from before the three features was measured the older way, so no difference is quoted). Deeper scan still adds the roughly 46 MB model download; the classifier file is 112 bytes because no head shipped. Default (Deeper off) analysis output is byte-identical to the earlier rules-only output (checked by test/rules-only-identical.test.cjs).

### Load time

The page loads 66 script files. Before 2026-12-04 they were plain script tags at the end of the body, and Edge fetched them one after another, so a cold first visit cost about one network round trip per file (66 x about 40 ms on GitHub Pages, and much more when single requests were slow). The script tags now carry `defer`: the browser fetches all of them at once and still runs them in document order after the page is parsed. Headless Edge, fresh profile, local server with 40 ms added latency, 6 runs each: time until the checklists are loaded went from 4.7 s (median, range 4.5 to 4.9 s) to 1.8 s (1.4 to 2.0 s). Run order, analysis output and the files downloaded are unchanged; the page is 396 bytes larger.

### Limits of this evidence

One author wrote the rules, the question set, the highlight set and the label mappings, and one rater (the author) made every label judgement. The held-out carve is 150 contracts, but the units within a contract are not independent, so the Wilson intervals and the McNemar p-value are too narrow; the effective sample is closer to the document count. CUAD labels are mapped onto our checklist items by hand, and the mapping is marked weak for two items. Ask and the classifier were tested on English commercial contracts only, not on the consumer documents (rental, loan, card) that are the app's main use. The D evaluation did not run. Screenshots 07 and 08 below are real for Ask (real model, bundled sample) and a stub for Simplify.

| View | File |
|---|---|
| Ask your document (real model on a bundled sample, with the experimental caveat) | docs/screenshots/07-ask-document.png |
| Simplify panel. The output is from a stub LanguageModel that echoes the highlight, not from a real model | docs/screenshots/08-simplify-panel.png |

![Ask your document](docs/screenshots/07-ask-document.png)
![Simplify panel, stub engine output](docs/screenshots/08-simplify-panel.png)
## Privacy

- Your document is never sent anywhere. The page has no upload endpoint and no server component.
- Only static files are downloaded, from the same site as the page. The first visit downloads about 1.2 MB of pages, scripts, rules data and the PDF reader, with the Deeper scan off (scripts/measure-firstload.cjs gives the exact count; it was about 47.3 MB before the model became opt-in). Ticking Deeper scan downloads about 46 MB more (model, tokenizer and WebAssembly runtime; 46,216,937 bytes measured). vendor/MANIFEST.json totals 47,757,917 bytes for everything vendored. Later visits ask the server whether the files changed and reuse your browser's copy when they did not (revalidated, not re-downloaded). The smoke test does not prove skipped requests, so "downloaded once" is not claimed.
- A Content-Security-Policy in index.html allows scripts, workers, connections and frames from the page's own origin only (`connect-src 'self'`, `worker-src 'self'`, `default-src 'none'`). The worker also wraps fetch and XMLHttpRequest and refuses any other origin.
- No localStorage, sessionStorage, IndexedDB, cookies or Cache API entries hold document text (smoke test G17). The browser's normal HTTP cache holds only public static files (and the model files if you used Deeper scan).
- Model weights are vendored in vendor/ with a SHA-256 manifest that a test verifies. No CDN and no API key.
- The local server (scripts/serve.cjs) binds 127.0.0.1 only. scripts/selfscan.cjs checks the repository for all-interfaces binds, stray listen calls, external URLs and storage APIs.
- Law-note links open with `rel="noopener noreferrer"` and the page sets a no-referrer policy.

## Limitations

- Heuristic redaction can leak. Names without a title or label, free-form addresses and unlabelled account numbers, dates of birth and ID numbers are the known-miss group (G11c): in run 1, 7 were planted and 2 redacted; in run 2, 4 were planted and 2 redacted (the bare name and the unlabelled address were not). None of those planted values leaked into the exports in the measured runs, but that is not a guarantee. Read the redacted view before you share anything. The "Show original" toggle applies to the document pane, and originals appear only in the document pane (Ask always shows redacted text).
- Document type detection is weak on unseen wording (G10 and G10b above). When it is wrong or unsure the checklist, missing list and costs are empty or wrong. You can pick the type by hand.
- Number extraction and cost maths fail on many unseen documents (G13, G14, G15). Costs show "cannot compute" rather than a guess, but one cannot-compute case in run 1 returned a value.
- No OCR. Scanned PDFs and photos are not read.
- English only. A notice appears when the text does not look like English: at least 40 letters and either more than 30% of the letters outside the Latin script, or at least 40 words with fewer than 8% of them common English words (the, and, of, to, shall and similar). It is a rough check; a Latin-script text in another language with many English loan words can pass it.
- Word headers, footers and footnotes inside .docx files are not read.
- Compare is rule-decided; a clause can be labelled "neutral" when "changed - review" would be right (G21c).
- Indian-law notes cover five provisions only and are not a legal opinion.
- The evaluation corpus is invented, small and written by the same person who wrote the rules.

## Future work

- Compare more than two versions, and improve the moved-clause label.
- OCR for scanned documents.
- Better document-type detection and number extraction (the largest source of failed gates).
- More Indian-law notes, each with a primary source.
- Gold data for the distant-jurisdiction and law-note gates (G26, G28).
- A server-side option is not planned. If one were added it would need its own privacy review.

## Run it

Needs Node 22 or later. Nothing to install to use the app: serve the folder as static files.

```
node scripts/serve.cjs            (serves on 127.0.0.1, default port 4401)
npm test                          (unit tests, offline)
node scripts/selfscan.cjs         (host and URL scan)
node scripts/smoke.cjs            (headless Edge smoke test on 127.0.0.1)
node scripts/screenshots.cjs      (regenerates docs/screenshots/)
```

Dev dependencies (@huggingface/transformers and pdfjs-dist, pinned) are used only by scripts/fetch-assets.cjs and the eval tools to vendor assets and run the evaluation. The app does not load them at runtime.

## Licences

all-MiniLM-L6-v2: Apache-2.0. Transformers.js: Apache-2.0. onnxruntime-web: MIT. pdf.js: Apache-2.0. Licence texts sit next to the vendored files. The PII detection modules in js/pii/vendor/ are copied from the author's sibling project indiapii-guard (hashes in PROVENANCE.md).

Fine Print X-ray itself is released under the MIT License (see LICENSE).

Real-contract benchmark data: CUAD v1 (The Atticus Project; Hendrycks, Burns, Chen and Ball, NeurIPS 2021) and ContractNLI (Hitachi America; Koreeda and Manning, Findings of EMNLP 2021) are licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). The datasets are not in this repository. docs/eval/REAL-CONTRACT-MISSES.md and the result files in eval/external-benchmark/results/ quote short labelled excerpts (160 characters at most) from them, with document names as given in the datasets; changes made: excerpts are cut to 160 characters and, in the misses list only, non-ASCII characters are shown as ? and four terms are replaced by [term omitted]. Full attribution is in docs/eval/REAL-CONTRACT-BENCHMARK.md. CLAUDETTE (European University Institute) text is not included: only document names and sentence indexes appear.

The evaluation sets were all written by the author, who also wrote the rules. The dev and held-out sets therefore share one author's habits, and the held-out scores should be read with that in mind (see "Held-out contamination" and docs/eval/CONTAMINATION-NOTE.md for a recorded lapse).
