# Fine Print X-ray: pre-registration of the core evaluation corpus

Status: committed together with `eval/gates.json`, `eval/corpus/split.json`, the corpus and `eval/preflight.cjs`, before any measurement, tuning run or pipeline run on the corpus. No evaluation has been run. The `eval/results/` directory does not exist.

The gate definitions are in `docs/eval/GATES.md` (frozen region, committed in 4292eab before any corpus file). `eval/gates.json` copies the gate text verbatim and records the SHA-256 of the frozen region and of every file under `eval/corpus/`.

## 1. Corpus

All text is synthetic. People, addresses, phone numbers and account numbers are invented. Aadhaar numbers pass the Verhoeff checksum, card numbers pass Luhn, GSTINs pass the check character, PAN, IFSC and UPI values follow the public structure with invented letters. No real document, no Amazon data.

| Type | Dev | Held-out |
|---|---|---|
| rental | 3 (rental-01 to 03) | 2 (rental-04, 05) |
| employment | 3 (employment-01 to 03) | 2 (employment-04, 05) |
| loan | 2 (loan-01, 02) | 2 (loan-03, 04) |
| card_emi | 2 (card_emi-01, 02) | 2 (card_emi-03, 04) |
| insurance | 2 (insurance-01, 02) | 2 (insurance-03, 04) |
| nda | 2 (nda-01, 02) | 2 (nda-03, 04) |
| tos | 2 (tos-01, 02) | 2 (tos-03, 04) |
| vendor | 2 (vendor-01, 02) | 2 (vendor-03, 04) |
| Total | 18 | 16 |

Each document is `eval/corpus/<split>/<id>.txt` with `<id>.gold.json`. The split is the fixed table in `eval/corpus/split.json`, assigned by id before any measurement.

Authoring facts recorded now (counts of authoring intent, not measurements):

- Mandatory checklist items deliberately absent: dev 34 of 140 (24 percent); held-out 33 of 124 (27 percent). Every type has at least one document with a high-severity mandatory item absent.
- Gold-present clause instances: dev 130; held-out 108 (the gate text says about 110).
- Paraphrase intent (clauses worded to avoid rule keywords): dev 48 of 130 (37 percent); held-out 28 of 108 (26 percent). The held-out share is below the 40 percent target. The gated paraphrase subset is computed from the rules-only run, not from this intent flag (design 16.2).
- Every type has a number-ambiguity or number-missing case and a cannot-compute cost case. Indian formats appear in both splits (`Rs 1,50,000`, `Rs. 2.5 lakh`, `Rs 12,50,000/-`, `Rs. 18 lakh`, `Rs. 10 lakh`).
- At least one clause per type sits in a schedule, annexure or footnote (`region: annexure` in gold).
- The dev documents were written first. The held-out documents were written in a separate later pass with different clause wording and different closing boilerplate. They were not opened, printed or searched after being written; their files were only copied and hashed. The same person wrote the rules, the exemplars and the documents, so independence is limited.

## 2. Gold file contents

`<id>.gold.json` holds: `items` (present with `spans` and `region`, or `present: false`), `numbers`, `cost`, `pii` and `protected`. Offsets are into the original text. A loader test (`test/corpus.test.cjs`) asserts that every `pii` value equals `text.slice(start, end)` and that all offsets are in range.

Units in `numbers`: money in paise; percent as a plain number; multiples as a plain number of months of rent; keys ending in `_months` in months; keys ending in `_days`, `notice_window` and `payment_days` in days; dates as `YYYY-MM-DD`. A key is omitted when the document does not state a single unambiguous value for it (missing, words only, or two different amounts).

`cost` entries name the calculator, the user input (month or claim in rupees) and the expected result: `ok` with `valuePaise` (or `valuePct` for the effective annual rate, tolerance 0.05 percentage points) or `cannot_compute`. Expected values were computed by hand from the document figures with an independent implementation of the formulas in design section 10, not by running the pipeline.

## 3. Planted personal data

Each planted item carries a `form` tag and `expectedMiss`. The gated group (`expectedMiss: false`) is counted in G11a (structured identifiers) and G11b (NAME, ADDRESS, DOB, ID_NUMBER). The known-miss group (`expectedMiss: true`) is reported one by one under G11c with no threshold; the README states these forms can leak. No PAN, IFSC or UPI form is a known miss; lowercase PAN, lowercase IFSC and unlabelled unknown-handle UPI are in the gated group.

Planted forms per document type (counts across the documents of the type):

- card_emi
  - gated group: ADDRESS:labelled-pin (dev 1, held-out 0); CARD:spaced (dev 1, held-out 1); CARD:unspaced (dev 1, held-out 0); EMAIL:plain (dev 2, held-out 1); GSTIN:plain (dev 1, held-out 1); ID_NUMBER:labelled (dev 1, held-out 2); IFSC:canonical-labelled (dev 1, held-out 0); NAME:honorific (dev 1, held-out 1); NAME:label (dev 1, held-out 1); PHONE:labelled10 (dev 1, held-out 1); PHONE:plus91 (dev 1, held-out 0)
  - known-miss group: ADDRESS:unlabelled (dev 0, held-out 1)
- employment
  - gated group: AADHAAR:spaced (dev 1, held-out 0); AADHAAR:unspaced (dev 0, held-out 1); ADDRESS:labelled (dev 0, held-out 1); ADDRESS:labelled-pin (dev 1, held-out 0); DOB:labelled (dev 1, held-out 1); EMAIL:plain (dev 2, held-out 1); GSTIN:plain (dev 1, held-out 0); ID_NUMBER:labelled (dev 2, held-out 1); IFSC:lowercase (dev 0, held-out 1); NAME:honorific (dev 3, held-out 1); NAME:label (dev 1, held-out 1); NAME:signature (dev 1, held-out 0); PAN:canonical (dev 1, held-out 0); PAN:labelled (dev 1, held-out 1); PHONE:labelled10 (dev 2, held-out 1); PHONE:plus91 (dev 1, held-out 0); UPI:labelled-unknown (dev 0, held-out 1); UPI:unknown-handle (dev 1, held-out 0)
  - known-miss group: ADDRESS:unlabelled (dev 1, held-out 0); BANK_ACCOUNT:bare (dev 0, held-out 1); DOB:unlabelled (dev 0, held-out 1); ID_NUMBER:unlabelled (dev 1, held-out 0)
- insurance
  - gated group: AADHAAR:spaced (dev 1, held-out 1); ADDRESS:labelled-pin (dev 1, held-out 1); BANK_ACCOUNT:labelled (dev 1, held-out 1); CARD:spaced (dev 1, held-out 0); DOB:labelled (dev 1, held-out 1); EMAIL:plain (dev 2, held-out 1); ID_NUMBER:labelled (dev 1, held-out 1); IFSC:lowercase (dev 1, held-out 0); NAME:honorific (dev 1, held-out 2); NAME:label (dev 1, held-out 1); PAN:labelled (dev 1, held-out 1); PHONE:labelled10 (dev 1, held-out 1); PHONE:plus91 (dev 1, held-out 1)
  - known-miss group: none
- loan
  - gated group: AADHAAR:spaced (dev 0, held-out 1); AADHAAR:unspaced (dev 1, held-out 0); ADDRESS:labelled (dev 1, held-out 1); ADDRESS:labelled-pin (dev 1, held-out 0); BANK_ACCOUNT:labelled (dev 0, held-out 1); DOB:labelled (dev 1, held-out 0); EMAIL:plain (dev 1, held-out 1); ID_NUMBER:labelled (dev 2, held-out 2); IFSC:canonical-labelled (dev 0, held-out 1); NAME:honorific (dev 2, held-out 1); NAME:label (dev 0, held-out 1); PAN:labelled (dev 1, held-out 0); PAN:lowercase (dev 1, held-out 1); PHONE:labelled10 (dev 1, held-out 1); PHONE:plus91 (dev 1, held-out 1); UPI:known-handle (dev 1, held-out 1)
  - known-miss group: BANK_ACCOUNT:bare (dev 1, held-out 0)
- nda
  - gated group: AADHAAR:unspaced (dev 0, held-out 1); ADDRESS:labelled (dev 1, held-out 0); EMAIL:plain (dev 1, held-out 2); GSTIN:plain (dev 1, held-out 1); ID_NUMBER:labelled (dev 1, held-out 0); NAME:honorific (dev 2, held-out 2); NAME:label (dev 1, held-out 1); PAN:lowercase (dev 0, held-out 1); PHONE:labelled10 (dev 2, held-out 1); UPI:unknown-handle (dev 1, held-out 1)
  - known-miss group: ADDRESS:unlabelled (dev 0, held-out 1)
- rental
  - gated group: AADHAAR:spaced (dev 1, held-out 1); AADHAAR:unspaced (dev 1, held-out 0); ADDRESS:labelled (dev 1, held-out 0); ADDRESS:labelled-pin (dev 1, held-out 1); BANK_ACCOUNT:labelled (dev 2, held-out 0); CARD:spaced (dev 0, held-out 1); DOB:labelled (dev 1, held-out 1); EMAIL:plain (dev 2, held-out 1); ID_NUMBER:labelled (dev 1, held-out 2); IFSC:canonical-labelled (dev 1, held-out 0); IFSC:lowercase (dev 1, held-out 0); NAME:honorific (dev 5, held-out 4); NAME:label (dev 1, held-out 0); PAN:labelled (dev 1, held-out 1); PAN:lowercase (dev 1, held-out 0); PHONE:labelled10 (dev 1, held-out 1); PHONE:plus91 (dev 1, held-out 1); UPI:known-handle (dev 1, held-out 0); UPI:labelled (dev 1, held-out 0); UPI:labelled-known (dev 0, held-out 1)
  - known-miss group: ADDRESS:unlabelled (dev 1, held-out 0); DOB:unlabelled (dev 1, held-out 0); ID_NUMBER:unlabelled (dev 0, held-out 1); NAME:bare (dev 1, held-out 1)
- tos
  - gated group: ADDRESS:labelled-pin (dev 1, held-out 0); CARD:unspaced (dev 1, held-out 1); EMAIL:plain (dev 2, held-out 2); GSTIN:plain (dev 0, held-out 1); ID_NUMBER:labelled (dev 1, held-out 1); NAME:honorific (dev 2, held-out 1); NAME:label (dev 0, held-out 1); PHONE:labelled10 (dev 1, held-out 1); PHONE:plus91 (dev 1, held-out 1); UPI:known-handle (dev 1, held-out 1)
  - known-miss group: none
- vendor
  - gated group: AADHAAR:unspaced (dev 1, held-out 0); BANK_ACCOUNT:labelled (dev 1, held-out 1); EMAIL:plain (dev 2, held-out 1); GSTIN:plain (dev 1, held-out 1); IFSC:canonical-labelled (dev 1, held-out 1); NAME:honorific (dev 2, held-out 3); PAN:labelled (dev 1, held-out 1); PAN:lowercase (dev 1, held-out 0); PHONE:labelled10 (dev 1, held-out 2); PHONE:plus91 (dev 1, held-out 0); UPI:known-handle (dev 1, held-out 1)
  - known-miss group: ADDRESS:unlabelled (dev 0, held-out 1); BANK_ACCOUNT:bare (dev 1, held-out 0)

Totals by form (all types):

| Group | Type:form | Dev | Held-out |
|---|---|---|---|
| gated | AADHAAR:spaced | 3 | 3 |
| gated | AADHAAR:unspaced | 3 | 2 |
| gated | ADDRESS:labelled | 3 | 2 |
| gated | ADDRESS:labelled-pin | 6 | 2 |
| gated | BANK_ACCOUNT:labelled | 4 | 3 |
| gated | CARD:spaced | 2 | 2 |
| gated | CARD:unspaced | 2 | 1 |
| gated | DOB:labelled | 4 | 3 |
| gated | EMAIL:plain | 14 | 10 |
| gated | GSTIN:plain | 4 | 4 |
| gated | ID_NUMBER:labelled | 9 | 9 |
| gated | IFSC:canonical-labelled | 3 | 2 |
| gated | IFSC:lowercase | 2 | 1 |
| gated | NAME:honorific | 18 | 15 |
| gated | NAME:label | 5 | 6 |
| gated | NAME:signature | 1 | 0 |
| gated | PAN:canonical | 1 | 0 |
| gated | PAN:labelled | 5 | 4 |
| gated | PAN:lowercase | 3 | 2 |
| gated | PHONE:labelled10 | 10 | 9 |
| gated | PHONE:plus91 | 7 | 4 |
| gated | UPI:known-handle | 4 | 3 |
| gated | UPI:labelled | 1 | 0 |
| gated | UPI:labelled-known | 0 | 1 |
| gated | UPI:labelled-unknown | 0 | 1 |
| gated | UPI:unknown-handle | 2 | 1 |
| known-miss | ADDRESS:unlabelled | 2 | 3 |
| known-miss | BANK_ACCOUNT:bare | 2 | 1 |
| known-miss | DOB:unlabelled | 1 | 1 |
| known-miss | ID_NUMBER:unlabelled | 1 | 1 |
| known-miss | NAME:bare | 1 | 1 |

## 4. Rules in prose

1. This file, `eval/gates.json`, `eval/corpus/split.json` and every corpus file are frozen once committed. A defect found later is reported as a deviation in `docs/EVAL-REPORT.md`, not repaired.
2. Tuning is allowed on dev only: T, M, document-type constants, rule patterns and exemplar wording. If the exemplar-copied-from-corpus check fires on a dev text, the exemplar is changed, never the document or its gold file. Each iteration is logged with a date in `eval/HISTORY.md`.
3. Dev numbers are reported in a separate table labelled "tuned on this data, not evidence". Only held-out numbers count.
4. Pre-registered parameters: per-type minimum guard confidence AADHAAR, PHONE, EMAIL, CARD, GSTIN 0.50; PAN, IFSC, UPI, BANK_ACCOUNT 0.35. Initial model parameters T = 0.60, M = 0.03. Runtime for gated model numbers: browser (WASM). The node runtime is a fallback only if the browser runner cannot start; the error is then recorded, T and M are re-tuned in node on dev first, and every model gate is labelled "not the shipping runtime".
5. The held-out run happens exactly once, after `data/model-params.json` is committed. It needs the flag `--i-understand-single-run`. A second held-out run is not allowed, except after a crash that happened before any metric was computed, with the reason written in the report. A failed held-out run is reported as it is and thresholds are not changed afterwards.
6. `eval/preflight.cjs` runs first in every runner. It exits non-zero unless: gates.json and split.json are committed and unmodified and unchanged since the gates commit; GATES.md was committed before the gates commit; no result file was added in or before the gates commit and no uncommitted result file predates it; every corpus file hash matches gates.json and no corpus file is unlisted or missing; no corpus file was committed before the gates commit; the frozen region of GATES.md matches the recorded hash. For the held-out split it also requires a committed, unmodified `data/model-params.json`, no existing `eval/results/heldout-*` file and the single-run flag.
7. Gates that cannot be measured are reported NOT MEASURED with the reduced claim stated. They are never dropped.
8. The addendum features (compare, deadlines, vague language, balance, location, jurisdiction, law notes) are not gated here. Their separate synthetic corpus is in `eval/corpus-addendum/`, committed after this file, outside the hashed core corpus, with no measurement run on it. Any gates for those features need an amendment before their first measurement.
