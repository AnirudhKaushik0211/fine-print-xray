# External benchmark on real public documents: pre-registered protocol
Version 1.0, written and committed BEFORE any measurement. Outside the FROZEN region of docs/eval/GATES.md (recorded there as AMENDMENT 4). Owner approval of the plan: 2026-12-01 (recorded in the author's private planning notes, not part of this repository).

Status at commit time: datasets downloaded and sample ids drawn by seed (ids only). The tool has not been run on any external document. No label was scored. No rule, exemplar or parameter is changed on external data, before or after the run.

## 1. Frozen tool
Tool commit: d2a3bce (HEAD when this protocol was written; this commit changes no source file). Parameters: data/model-params.json as committed. Model: MiniLM in-browser, SHA-256 afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1. Checklists: data/checklists/*.json as committed. Any change to these before the run voids this protocol.

## 2. Datasets, versions, licences
Downloaded 2026-12-02 into eval/external/ (git-ignored, not redistributed). Total download 165.5 MB (about 351 MB extracted; the ContractNLI raw PDFs are not extracted and not used).

| Dataset | URL | Licence | Zip SHA-256 |
|---|---|---|---|
| CUAD v1 (Atticus Project), 510 contracts, 41 clause types | https://zenodo.org/records/4595826/files/CUAD_v1.zip | CC BY 4.0 | 88b694d99007d39777fa44cd72daf8297773d285dc3eab0091ba32078888d18e |
| ContractNLI (Hitachi America), 607 NDAs (train 423, dev 61, test 123) | https://stanfordnlp.github.io/contract-nli/resources/contract-nli.zip | CC BY 4.0 (LICENSE file in the archive); the bundled TERMS file also applies | e03fc77bbf8b53e2976a250e81d8a294bc3d5e5fb014521e477dee9340d6287b |
| CLAUDETTE (EUI), 50 online Terms of Service, sentence-level unfairness labels | http://claudette.eui.eu/ToS.zip | Research use per the plan; no licence file is in the archive and the licence text was not independently verified. Used locally only, never redistributed | 14a7f96b0ac1ec86c4b97ac9db8b3d54c53ee9eae9248993e02881a354ba0bff |

The report records these licences again and cites the datasets. Not used: ToS;DR, LEDGAR, Indian public templates (unlabelled realism checks, not part of this run).

## 3. Mapping from dataset labels to tool items
A dataset label that is not in these tables is out of scope. A tool item that is not in these tables is not measured. The tables are final and are not extended after the run.

### 3.1 CUAD
Document text = the "context" in CUAD_v1.json. Gold present = the label has at least one non-empty answer.

| Tool item (checklist) | CUAD label(s) | Note |
|---|---|---|
| term_and_start (vendor) | Effective Date, Expiration Date | union. Agreement Date excluded (signing date is not the start) |
| auto_renewal (vendor) | Renewal Term, Notice Period To Terminate Renewal | union. CUAD also marks non-automatic renewals, so precision is expected to be understated |
| liability_cap (vendor) | Cap On Liability | Uncapped Liability excluded (opposite meaning) |
| arbitration_jurisdiction (vendor) | Governing Law | APPROXIMATE. CUAD has no arbitration or venue label; governing law is the nearest |
| termination_kill_fee (vendor) | Termination For Convenience | APPROXIMATE. CUAD has no kill-fee label |
| ip_deliverables (vendor) | Ip Ownership Assignment | |
| non_compete (employment) | Non-Compete | the item exists only in the employment checklist |
| non_solicit (employment) | No-Solicit Of Customers, No-Solicit Of Employees | union |

Each CUAD document is run twice: with the vendor checklist (first six items) and with the employment checklist (last two items). Only the mapped items are scored. Unmapped CUAD labels (for example Audit Rights, Most Favored Nation, Exclusivity, Insurance) and unmapped tool items (payment_schedule, confidentiality and others) are excluded.

### 3.2 ContractNLI
NDA checklist. Document text = "text". Gold present = the hypothesis label is Entailment or Contradiction; absent = NotMentioned. Gold spans = the annotated span ids.

| Tool item | ContractNLI hypothesis |
|---|---|
| non_solicit | nda-18 No solicitation |
| confidentiality_term | nda-19 Survival of obligations (APPROXIMATE) |
| data_sharing | nda-7 Sharing with third-parties (APPROXIMATE) |

All other hypotheses and all other NDA checklist items are out of scope.

### 3.3 CLAUDETTE
tos checklist. Document text = the lines of Sentences/<name>.txt joined by newline. Label 1 = unfair clause of that type, -1 = otherwise.

| Tool item | CLAUDETTE label directory |
|---|---|
| arbitration_jurisdiction | Labels_A (arbitration) union Labels_J (jurisdiction) |
| unilateral_changes | Labels_CH (unilateral change) |
| liability_cap | Labels_LTD (limitation of liability) |

Out of scope: Labels_LAW (choice of law), Labels_TER, Labels_CR, Labels_USE, and the tool items term_and_start, auto_renewal, data_sharing, cancellation_refund. A document is gold-present for an item when at least one sentence has label 1. CLAUDETTE labels only UNFAIR clauses, so a fair clause of the same type counts as "gold absent" and a tool hit on it is not a real false positive. Therefore no precision and no false-positive rate is reported for CLAUDETTE. Only recall on unfair clauses and the localisation hit rate are reported.

## 4. Sample, seed, dev slice
Selection script: eval/external-benchmark/select-sample.cjs (reads ids only). Output: eval/external-benchmark/SAMPLE.json, SHA-256 afeae01d661f01aa66aba425ebc5c5ca96920dacf97a8afbee0fb08172b9c95f. Seed 20261202 (ContractNLI uses seed+1 for the dev slice and seed+2 for the measured sample, CLAUDETTE seed+3).

| Dataset | Pool | Dev slice (sanity only) | Measured sample |
|---|---|---|---|
| CUAD | 510 | 5 | 50, disjoint from the dev slice |
| ContractNLI | dev split 61 for the dev slice; test split 123 for measurement | 3 (from the dev split) | 20 (from the test split) |
| CLAUDETTE | 50 | 3 | 47 (all remaining documents) |

CLAUDETTE uses all 47 remaining documents instead of the plan's 20 because unfair clauses are rare (1 to 3 per document in the files inspected) and 20 documents would give almost no positives. CUAD and ContractNLI sizes follow the plan.

Dev slice use, declared in advance: the 11 dev-slice documents are used only to check that the adapter works (text loads, gold offsets round-trip to the right text, the checklists run without error). No recall or precision number is computed or reported for them, and nothing is tuned from them. They are excluded from every measured number. The improvement pass in plan step 4 must use documents outside both the dev slice and the measured sample.

## 5. Metrics
Computed per dataset, per mapped item, and pooled per dataset. Unit = (document, mapped item). A detection = the tool reports the item as found in the document (existing eval runner output).
1. Recall = detections among gold-present units, with a Wilson 95 percent interval.
2. Precision = gold-present units among detections (CUAD and ContractNLI only, see 3.3), with a Wilson 95 percent interval.
3. Localisation hit rate = among gold-present units that were detected, the share where at least one reported evidence span overlaps a gold span by at least 1 character (CLAUDETTE: a labelled sentence), with a Wilson 95 percent interval.
4. Misses list: every gold-present unit not detected, with document id and gold text.
5. Per-category and per-dataset tables and a plain-language summary. Pooled numbers are micro averages over units. Units from one document are not independent, so the Wilson intervals are narrower than the true uncertainty, and the report says so.

Both modes (rules-only and rules+model, headless Edge, WASM, the pre-registered shipping runtime) are measured in the same invocation. Results are written to eval/external-benchmark/results/.

## 6. Pass marks (fixed now, never changed)
Pass marks apply to the pooled micro point estimates of the measured sample, with the interval reported next to them. A dataset's mark is decided only if it has at least 20 gold-present units in scope; otherwise the verdict is INCONCLUSIVE.
- EXT-1 Recall, rules+model mode: pooled recall at least 0.60 on CUAD, on ContractNLI and on CLAUDETTE.
- EXT-2 Precision, rules+model mode: pooled precision at least 0.60 on CUAD and on ContractNLI. Not applicable to CLAUDETTE.
- EXT-3 Localisation, rules+model mode: hit rate at least 0.50 on each dataset.
- EXT-4 (the G6 question, third data point; thresholds as G6 in eval/gates.json): over all gold-present units pooled across the three datasets, recall(rules+model) minus recall(rules-only) is at least +0.10, and the model recovers at least 0.25 of the units that rules-only misses.

Per-category results have no pass mark and are reported as measured. The APPROXIMATE mappings (CUAD Governing Law, CUAD Termination For Convenience, ContractNLI nda-19, ContractNLI nda-7) are also shown in a separate "weak mapping" row so a low number there is not read as a rules defect. They stay in the pooled numbers and in the pass marks, decided now to avoid choosing after the result. A FAIL is reported as FAIL.

## 7. Run rules
1. Run ONCE, both modes in one invocation, on the measured sample only, after this protocol is committed. The run script refuses a second run when a results file exists, in the style of eval/preflight.cjs.
2. A crash before any metric is computed may be re-run after the cause is fixed and recorded. A crash after any metric is computed does not allow a re-run.
3. No tuning of any rule, exemplar, parameter or checklist on external data. Misses and false positives go into the report as a list. Fixes belong to a separate improvement pass on different documents, and any re-measurement uses a fresh pre-registered sample.
4. Datasets are not committed. Committed: this protocol, SAMPLE.json, scripts, results, summary report.
5. After headless browser runs, Explorer is restarted per the owner's standing instruction. The owner's Word (PID 25104) is not closed.
6. npm test (node --test "test/**/*.test.cjs", baseline 388/388) must stay green.
