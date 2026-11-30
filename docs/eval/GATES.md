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

Empty at commit time. No measurement has been taken.
