# Fine Print X-ray: addendum evaluation corpus (synthetic)

Status: authored and committed with NO measurement of any kind. No pipeline, rules, model, tuning or evaluation run has touched these files. The addendum modules (deadline, vague, location, balance, compare) are not part of the Tier 1 build, so there is nothing to run them with yet.

This corpus is separate from the core corpus. It is not listed in `eval/gates.json`, it is not covered by the core preflight hash check, and it does not change `eval/corpus/`, `eval/corpus/split.json`, `eval/gates.json` or the frozen region of `docs/eval/GATES.md`. The addendum gates (design G20 to G28) do not exist yet. They must be added by an amendment BEFORE the first measurement of any addendum feature. Files here are frozen once committed; `MANIFEST.json` lists the SHA-256 of every other file.

All text is synthetic. People, companies and amounts are invented for this test. No real document, no real personal data, no Amazon data. Every file is ASCII.

The dev and held-out labels in `split.json` are a fixed table assigned by id before any measurement. All addendum files were written in one authoring pass by the same author who wrote the core rules, so the held-out label carries no independence beyond that stated in `eval/PREREG.md`.

## Layout

| Folder | Files | Cases | Gold field |
|---|---|---|---|
| deadline/ | `<id>.txt`, `<id>.gold.json` | 11 (7 computable, 4 refusals) | `deadline` |
| vague/ | same | 8 (6 with markers, 2 with none) | `vague`, `parties` |
| buried/ | same | 6 | `buried`, `parties` |
| balance/ | same | 6 | `parties`, `expectTilt` |
| pairs/<pair-id>/ | `A.txt`, `B.txt`, `changes.gold.json` | 7 version pairs | `changes` |

Offsets are character offsets into the text file next to the gold file (for pairs, into A.txt or B.txt as named).

## deadline/

`deadline.expect` is `{ status: "ok", endDate, cancelBy, autoRenew, renewsForMonths, endDateSource }` or `{ status: "cannot_compute", missing }`. Dates are ISO `YYYY-MM-DD`. Rules follow design 21.5: `endDate = addMonths(start, term) - 1 day` with the day clamped to the last day of the month, or the stated expiry date when the document states one (`endDateSource: "stated_expiry"`); `cancelBy = endDate - N days` for a window in days, or `addMonths(endDate, -N)` for a window in months. `renewsForMonths` is null when the document does not renew by itself (`autoRenew: false`). `missing` is one of `start_date_or_expiry`, `term`, `notice_window`, `window_longer_than_term`. A cannot-compute case must return no date. `inputsEvidence` gives the span of each input in the text. Whether a cancel-by date is already past depends on today's date and is not part of the gold.

## vague/

`vague` lists every vague-language marker in the document and nothing else: `start`/`end` is the matched phrase, `clauseStart`/`clauseEnd` is the clause, `patternId` is one of the design 21.2 marker ids, `kind` is discretion, open_ended or undefined_standard, and `favours` is the role id that holds the discretion, or null. Documents vague-07 and vague-08 contain no marker and must produce zero flags. `parties.roles` lists the role ids the document defines, consumer-side role first.

## buried/

`buried` lists checklist clauses with their region: `body`, `schedule`, `annexure`, `appendix` or `footnote`, and `buried` (true unless region is body). buried-06 contains two lines that begin like a region heading ("Schedule of payments shall be as follows." and "Annex the documents the Client wishes to share.") but are body text, and its payment clause is gold `body`.

## balance/

`parties.counts` gives, per role, `obligations`, `penalties` and `discretions`. Counting is per clause. A penalty clause and an indemnity clause also count as an obligation of the same role (they contain "shall" or "agrees to"). A clause about both parties counts for each role. A clause with no identifiable subject role is listed under `unattributed` and not counted. `parties.yourSide` is the first role of the type. `expectTilt` follows design 21.9: against = penalties(you) + discretions(other); forYou = penalties(other) + discretions(you); the result is "against_user" or "for_user" when the difference is at least 3 and the larger side is at least twice the smaller, otherwise "balanced". `indemnity` and `liabilityCap` list the clause spans with the roles involved. balance-06 is a mutual agreement (`mutual: true`).

## pairs/

`changes.gold.json` lists 8 or 9 changes per pair (design limit 6 to 10): `kind` is changed, added, removed, moved or cosmetic; `a` and `b` are the spans in A.txt and B.txt (added has only b, removed only a). `label` is the direction for the user side named in `side`: favourable, unfavourable or neutral, judged by a person reading the change, not by the rules. `decidable` is true when the design 21.10 rules can decide the label (a number with a better direction changed, or a riskOnly or mustState item added or removed). Every pair has at least 2 cosmetic edits (labelled neutral), at least 3 decidable changes, and at least one moved or non-numeric change. A cosmetic change differs only in case, punctuation or numbering. A moved clause has identical text in a different position.

## Authoring facts

- 11 deadline, 8 vague, 6 buried, 6 balance documents and 7 version pairs (4 dev, 3 held-out).
- Pair split: dev pair-rental-01, pair-employment-01, pair-vendor-01, pair-nda-01; held-out pair-rental-02, pair-loan-01, pair-tos-01.
