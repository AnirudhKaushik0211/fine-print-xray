# Field test summary (informal, 2026-12-02)

This is a short public summary of an informal field test of the published site and of the fixes made after it. It is not a pre-registered evaluation. No document text is copied here. The documents themselves are not in this repository.

## What was tested

- One person ran the published site against 21 public documents and read each result against the source text by hand.
- Document types and counts: credit card terms 3, loan key fact statements 2, gold loan terms 1, card EMI terms 1, health insurance information sheets 3, rental 2 (one is a statute, one a private template), NDA 3, employment offer letter 1, terms of service 3, vendor or procurement terms 2.
- Mode: rules-only (Deeper scan off) for all 21. Deeper scan was run on 5 of them. One Compare run.
- Three documents were HTML pages that were converted to text before pasting. The rest were PDFs and one .docx, uploaded as files.
- Limits: one rater, no second check, rows chosen by the rater while reading, small sample, several documents are blank templates. The counts describe this sample only.

## Rough tally from the test (single rater)

About 7 in 10 of the findings the tool flagged were right and 2 in 10 were wrong (113 flagged rows: 80 right, 10 partly right, 23 wrong). 36 clauses the rater noticed were not surfaced. These are not recall or precision figures.

## Bugs found, and what was done

| Id | Problem seen | Status |
|---|---|---|
| B1 | "Not found" shown for clauses that are in the document (penal interest and late charges written in plurals or in another order, a payment due for leaving inside the lock-in, a clause allowing changes only by written agreement) | Fixed |
| B2 | A lender-chosen arbitrator and a courts clause reported as absent in the forum card | Fixed |
| B3 | Wrong or empty headline numbers: a currency sign at the end of a table header took the next row number as an EMI; sentences with no figure ("The loan is."); an EMI taken from a closure example; a per-day fee used as the upfront fee | Fixed |
| B4 | Stated monthly or annual rate not used in the Costs view | Fixed |
| B5 | Quote attached to a heading that does not match it (wrong clause for the item) | Deferred |
| B6 | Long pre-existing-disease waiting periods not shown | Deferred |
| B7 | Compare gives little signal on a real pair | Not touched, by design |
| B8 | High-value clauses with no checklist item (unilateral rate change, forfeiture, perpetual licence and similar) | Deferred |
| B9 | Quotes cut off before the useful sentence | Deferred |

## What changed in the code

- **Search the whole text before saying "not found" (B1, B2).** For a small set of items (penal interest, late fee, cost of leaving early, penalties and forfeiture, changes by one side) the whole document is searched for the item's keyword family. A strong match gives a finding with the clause quoted, marked low confidence. A weak match lists the item as "Possibly present" with the passage, not as "Not found". An item with no family wording anywhere is still "Not found". The forum card also reads "governed by ... and the courts of ..." and "shall be settled by arbitration", and says when the arbitrator is chosen by one side.
- **Amounts and sentences (B3).** A currency sign must sit on the same line as its amount. A figure after "(last ...)" is the final instalment and is not taken as the regular EMI. Amounts in worked examples and closure illustrations are not read as the EMI or the annual fee. A per-day amount carries a "daily" basis, and a per-day fee is no longer used as the one-time fee. A found-text with no figure is replaced by a plain sentence.
- **Printed rate (B4).** When the document prints a monthly or annual rate, the Costs tab shows the monthly rate, the annual equivalent, the compounded annual rate, and a worked example when an amount and a tenure are present. Penal, late and revised rates are not taken as the base rate. Where nothing is printed the existing "cannot compute" messages stay.

## Deferred and why

B5 and B6 (quote relevance, waiting periods) need rule changes per item or a change to how page headers and footers are removed before clauses are split. That touches every document and was not judged small enough to do safely here. B8 needs new checklist items. B9 needs a change in how quotes are cut. B7 (Compare) was out of scope.

## Evaluation status

The evaluation results in docs/EVAL-REPORT.md and docs/eval/ were measured on the earlier version (commit 9626068). The rules changed after that. Held-out sets were not run again, and the frozen region of docs/eval/GATES.md, the gates, earlier result files and the corpora are unchanged.

An informal comparison on the 18 dev documents (dev is tuned data, so this is not evidence), rules-only, old rules against new rules:

| Measure | Old | New |
|---|---|---|
| Gold-present items found | 90 | 90 |
| Gold-present items missed | 40 | 40 |
| Gold-absent items flagged | 0 | 0 |
| Items listed "not found" | 69 | 69 |

The dev corpus has no document that the new family search changes, so the counts are the same. The new tests (test/fieldfix.test.cjs) use invented text that reproduces each pattern.
