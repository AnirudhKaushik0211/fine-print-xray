# Real-contract benchmark: external benchmark on real public documents

One run, 2026-12-02, on public datasets of real contracts and terms of service. Rules-only and rules+model were measured in the same invocation (headless Edge 158.0.4370.45, WASM, the shipping runtime). The protocol was committed before any measurement (2f08e12, `docs/eval/EXTERNAL-BENCHMARK-PROTOCOL.md`, GATES.md AMENDMENT 4). No rule, exemplar, parameter or checklist was changed on this data. All numbers below come from `eval/external-benchmark/results/external-run.json` through `eval/external-benchmark/summarize.cjs` (tables are the script output, copied unedited).

## Summary in plain language

- The tool finds the right kind of clause in roughly 3 to 4 of every 5 cases where a lawyer labelled one (recall 0.79 on CUAD, 0.74 on ContractNLI, 0.79 on CLAUDETTE with the model on). When it flags a clause on CUAD, 0.78 of those flags match a labelled clause; on ContractNLI 0.87.
- All pre-registered marks EXT-1 to EXT-3 pass on all three datasets. EXT-4 (does the model help) fails: the model raised recall by +0.056, below the +0.10 mark, and it recovered 19 of the 91 units that rules-only missed (0.209, mark 0.25). The honest conclusion about the model matches the two earlier held-out runs: rules do most of the work, and the model adds a small gain.
- Localisation is the weaker point on CUAD and ContractNLI (0.61 and 0.65). The tool often reports the item as present but points at a different passage than the labelled one. On CLAUDETTE it is 0.92.
- Weak spots, with the numbers: employment non-compete (recall 0.222, 2/9) and non-solicit (0.429, 3/7), IP assignment (0.545, 6/11), CLAUDETTE unilateral changes (0.609, 28/46), and CUAD termination for convenience, which has precision 0.444 (16/36) because the tool's termination item fires on many contracts without a labelled convenience clause.
- Limits: the intervals are narrower than the true uncertainty because several units come from one document. Four mappings are approximate. CUAD contracts are mostly US commercial agreements, the tool's checklists were written for Indian consumer and vendor documents, and the employment items were run on contracts that are not employment contracts.

## What was run

| Item | Value |
|---|---|
| Tool | commit 0b74a2d (no file under `js/` or `data/` changed afterwards; the runner refuses otherwise). Runner committed as 23109d3. The run recorded `head` 2f08e12 in its metadata, which is the protocol commit and not the runner commit; the tool files are the same at both |
| Model | MiniLM, SHA-256 afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1 |
| Sample | `eval/external-benchmark/SAMPLE.json` (SHA-256 afeae01d661f01aa66aba425ebc5c5ca96920dacf97a8afbee0fb08172b9c95f), seed 20261202 |
| Measured documents | CUAD 50, ContractNLI 20 (test split), CLAUDETTE 47 |
| Dev slice | 11 documents, used only to check the adapters. No metric was computed for them |
| Run time | 2026-12-02 09:37 to 10:31 UTC |
| Units | 601 (document, item) pairs: CUAD 400, ContractNLI 60, CLAUDETTE 141. Gold present: 179, 27, 135 |
| Pass marks | EXT-1 to EXT-4 in the protocol, fixed before the run |

A detection is any finding for the item in the document. Localisation counts a detected, gold-present unit as a hit when any reported span for the item overlaps a labelled span by at least one character. CUAD is run twice per contract: the vendor checklist for six items and the employment checklist for two. For CLAUDETTE only unfair clauses are labelled, so precision is not reported.

## Datasets and licences

| Dataset | Licence | Source | Citation |
|---|---|---|---|
| CUAD v1 (Atticus Project) | CC BY 4.0 | https://zenodo.org/records/4595826 | Hendrycks, Burns, Chen, Ball. CUAD: An Expert-Annotated NLP Dataset for Legal Contract Review. NeurIPS 2021 Datasets and Benchmarks |
| ContractNLI (Hitachi America) | CC BY 4.0 (LICENSE in the archive; the bundled TERMS file also applies) | https://stanfordnlp.github.io/contract-nli/ | Koreeda, Manning. ContractNLI: A Dataset for Document-level Natural Language Inference for Contracts. Findings of EMNLP 2021 |
| CLAUDETTE (EUI) | Research use. The archive has no licence file and the licence text was not independently verified | http://claudette.eui.eu/ToS.zip | Lippi et al. CLAUDETTE: an automated detector of potentially unfair clauses in online terms of service. Artificial Intelligence and Law, 2019 |

The datasets are not in this repository (`eval/external/` is git-ignored). The misses list quotes short excerpts (160 characters at most) of CUAD and ContractNLI labelled text under their CC BY 4.0 licences, with the attribution above. It contains no CLAUDETTE text, only document names and sentence indexes. Zip hashes are in the protocol.

## Results

Wilson 95% intervals in brackets, counts in parentheses. Several units come from the same document, so the intervals are narrower than the true uncertainty. Weak mappings are CUAD arbitration_jurisdiction (Governing Law) and termination_kill_fee (Termination For Convenience), and ContractNLI confidentiality_term (nda-19) and data_sharing (nda-7).

### Per dataset, pooled
| Dataset | Mode | Units | Gold present | Recall | Precision | Localisation |
|---|---|---|---|---|---|---|
| CUAD | rules-only | 400 | 179 | 0.732 [0.663, 0.791] (131/179) | 0.814 [0.746, 0.866] (131/161) | 0.595 [0.510, 0.676] (78/131) |
| CUAD | rules+model | 400 | 179 | 0.793 [0.728, 0.846] (142/179) | 0.780 [0.715, 0.834] (142/182) | 0.613 [0.531, 0.689] (87/142) |
| ContractNLI | rules-only | 60 | 27 | 0.630 [0.442, 0.785] (17/27) | 0.944 [0.742, 0.990] (17/18) | 0.706 [0.469, 0.867] (12/17) |
| ContractNLI | rules+model | 60 | 27 | 0.741 [0.553, 0.868] (20/27) | 0.870 [0.679, 0.955] (20/23) | 0.650 [0.433, 0.819] (13/20) |
| CLAUDETTE | rules-only | 141 | 135 | 0.756 [0.677, 0.820] (102/135) | not reported | 0.931 [0.865, 0.966] (95/102) |
| CLAUDETTE | rules+model | 141 | 135 | 0.793 [0.717, 0.852] (107/135) | not reported | 0.916 [0.848, 0.955] (98/107) |

### Per category (tool item)
| Dataset | Item | Weak mapping | Mode | Gold present | Recall | Precision | Localisation |
|---|---|---|---|---|---|---|---|
| CUAD | term_and_start | no | rules-only | 44 | 0.955 [0.849, 0.987] (42/44) | 0.955 [0.849, 0.987] (42/44) | 0.667 [0.516, 0.790] (28/42) |
| CUAD | term_and_start | no | rules+model | 44 | 1.000 [0.920, 1.000] (44/44) | 0.957 [0.855, 0.988] (44/46) | 0.659 [0.511, 0.781] (29/44) |
| CUAD | auto_renewal | no | rules-only | 16 | 0.688 [0.444, 0.858] (11/16) | 1.000 [0.741, 1.000] (11/11) | 1.000 [0.741, 1.000] (11/11) |
| CUAD | auto_renewal | no | rules+model | 16 | 0.813 [0.570, 0.934] (13/16) | 0.765 [0.527, 0.904] (13/17) | 1.000 [0.772, 1.000] (13/13) |
| CUAD | liability_cap | no | rules-only | 28 | 0.643 [0.458, 0.793] (18/28) | 0.818 [0.615, 0.927] (18/22) | 0.556 [0.337, 0.754] (10/18) |
| CUAD | liability_cap | no | rules+model | 28 | 0.893 [0.728, 0.963] (25/28) | 0.862 [0.694, 0.945] (25/29) | 0.640 [0.445, 0.798] (16/25) |
| CUAD | arbitration_jurisdiction | yes | rules-only | 46 | 0.717 [0.575, 0.827] (33/46) | 0.971 [0.851, 0.995] (33/34) | 0.485 [0.325, 0.648] (16/33) |
| CUAD | arbitration_jurisdiction | yes | rules+model | 46 | 0.717 [0.575, 0.827] (33/46) | 0.971 [0.851, 0.995] (33/34) | 0.485 [0.325, 0.648] (16/33) |
| CUAD | termination_kill_fee | yes | rules-only | 18 | 0.889 [0.672, 0.969] (16/18) | 0.444 [0.295, 0.604] (16/36) | 0.563 [0.332, 0.769] (9/16) |
| CUAD | termination_kill_fee | yes | rules+model | 18 | 0.889 [0.672, 0.969] (16/18) | 0.444 [0.295, 0.604] (16/36) | 0.563 [0.332, 0.769] (9/16) |
| CUAD | ip_deliverables | no | rules-only | 11 | 0.545 [0.280, 0.787] (6/11) | 0.750 [0.409, 0.929] (6/8) | 0.333 [0.097, 0.700] (2/6) |
| CUAD | ip_deliverables | no | rules+model | 11 | 0.545 [0.280, 0.787] (6/11) | 0.667 [0.354, 0.879] (6/9) | 0.333 [0.097, 0.700] (2/6) |
| CUAD | non_compete (employment) | no | rules-only | 9 | 0.222 [0.063, 0.547] (2/9) | 1.000 [0.342, 1.000] (2/2) | 0.000 [0.000, 0.658] (0/2) |
| CUAD | non_compete (employment) | no | rules+model | 9 | 0.222 [0.063, 0.547] (2/9) | 0.667 [0.208, 0.939] (2/3) | 0.000 [0.000, 0.658] (0/2) |
| CUAD | non_solicit (employment) | no | rules-only | 7 | 0.429 [0.158, 0.750] (3/7) | 0.750 [0.301, 0.954] (3/4) | 0.667 [0.208, 0.939] (2/3) |
| CUAD | non_solicit (employment) | no | rules+model | 7 | 0.429 [0.158, 0.750] (3/7) | 0.375 [0.137, 0.694] (3/8) | 0.667 [0.208, 0.939] (2/3) |
| ContractNLI | non_solicit | no | rules-only | 2 | 1.000 [0.342, 1.000] (2/2) | 1.000 [0.342, 1.000] (2/2) | 1.000 [0.342, 1.000] (2/2) |
| ContractNLI | non_solicit | no | rules+model | 2 | 1.000 [0.342, 1.000] (2/2) | 0.667 [0.208, 0.939] (2/3) | 1.000 [0.342, 1.000] (2/2) |
| ContractNLI | confidentiality_term | yes | rules-only | 13 | 0.538 [0.291, 0.768] (7/13) | 1.000 [0.646, 1.000] (7/7) | 1.000 [0.646, 1.000] (7/7) |
| ContractNLI | confidentiality_term | yes | rules+model | 13 | 0.692 [0.424, 0.873] (9/13) | 1.000 [0.701, 1.000] (9/9) | 0.889 [0.565, 0.980] (8/9) |
| ContractNLI | data_sharing | yes | rules-only | 12 | 0.667 [0.391, 0.862] (8/12) | 0.889 [0.565, 0.980] (8/9) | 0.375 [0.137, 0.694] (3/8) |
| ContractNLI | data_sharing | yes | rules+model | 12 | 0.750 [0.468, 0.911] (9/12) | 0.818 [0.523, 0.949] (9/11) | 0.333 [0.121, 0.646] (3/9) |
| CLAUDETTE | arbitration_jurisdiction | no | rules-only | 43 | 0.837 [0.700, 0.919] (36/43) | not reported | 0.861 [0.713, 0.939] (31/36) |
| CLAUDETTE | arbitration_jurisdiction | no | rules+model | 43 | 0.837 [0.700, 0.919] (36/43) | not reported | 0.861 [0.713, 0.939] (31/36) |
| CLAUDETTE | unilateral_changes | no | rules-only | 46 | 0.500 [0.361, 0.639] (23/46) | not reported | 1.000 [0.857, 1.000] (23/23) |
| CLAUDETTE | unilateral_changes | no | rules+model | 46 | 0.609 [0.465, 0.736] (28/46) | not reported | 0.929 [0.774, 0.980] (26/28) |
| CLAUDETTE | liability_cap | no | rules-only | 46 | 0.935 [0.825, 0.978] (43/46) | not reported | 0.953 [0.845, 0.987] (41/43) |
| CLAUDETTE | liability_cap | no | rules+model | 46 | 0.935 [0.825, 0.978] (43/46) | not reported | 0.953 [0.845, 0.987] (41/43) |

Per-category rows have few units (2 to 46 gold-present) and carry no pass mark. ContractNLI non_solicit has 2 gold-present units and is only an anecdote.

### Weak-mapping rows versus the rest (rules+model)
| Dataset | Rows | Gold present | Recall | Precision |
|---|---|---|---|---|
| CUAD | weak (approximate) mappings | 64 | 0.766 [0.649, 0.853] (49/64) | 0.700 [0.585, 0.795] (49/70) |
| CUAD | other mappings | 115 | 0.809 [0.727, 0.870] (93/115) | 0.830 [0.750, 0.889] (93/112) |
| ContractNLI | weak (approximate) mappings | 25 | 0.720 [0.524, 0.857] (18/25) | 0.900 [0.699, 0.972] (18/20) |
| ContractNLI | other mappings | 2 | 1.000 [0.342, 1.000] (2/2) | 0.667 [0.208, 0.939] (2/3) |
| CLAUDETTE | other mappings | 135 | 0.793 [0.717, 0.852] (107/135) | not reported |

The weak mappings stay in the pooled numbers and the pass marks, as fixed in the protocol.

### Verdicts against the pre-registered pass marks
| Mark | Threshold | Measured (rules+model) | Verdict |
|---|---|---|---|
| EXT-1 CUAD | recall at least 0.60 | 0.793 | PASS |
| EXT-2 CUAD | precision at least 0.60 | 0.780 | PASS |
| EXT-3 CUAD | localisation at least 0.50 | 0.613 | PASS |
| EXT-1 ContractNLI | recall at least 0.60 | 0.741 | PASS |
| EXT-2 ContractNLI | precision at least 0.60 | 0.870 | PASS |
| EXT-3 ContractNLI | localisation at least 0.50 | 0.650 | PASS |
| EXT-1 CLAUDETTE | recall at least 0.60 | 0.793 | PASS |
| EXT-3 CLAUDETTE | localisation at least 0.50 | 0.916 | PASS |
| EXT-4 | lift at least +0.10 and recovered share at least 0.25 | lift +0.056, recovered share 0.209 | FAIL |

Point estimates decide the marks, as pre-registered. Lower bounds of the intervals: CUAD recall 0.728, ContractNLI recall 0.553 (below 0.60), CUAD localisation 0.531, ContractNLI localisation 0.433 (below 0.50). Two marks that pass on the point estimate therefore have an interval that reaches under the mark: ContractNLI EXT-1 and EXT-3. With 27 gold-present ContractNLI units, those two passes are not firm.

## Does the model help on real contracts? (G6-style lift, third data point)

| Gold-present units | Rules-only recall | Rules+model recall | Lift | Rules-only misses | Recovered by model | Recovered share |
|---|---|---|---|---|---|---|
| 341 | 0.733 [0.684, 0.777] (250/341) | 0.789 [0.742, 0.829] (269/341) | +0.056 | 91 | 19 | 0.209 |

Recovered share 19/91 = 0.209 [0.138, 0.303]. Per dataset the lift is CUAD +0.061 (11 of 48 rules-only misses recovered), ContractNLI +0.111 (3 of 10), CLAUDETTE +0.037 (5 of 33).

| Data | Lift | Model recovery of rules-only misses | G6 mark (+0.10 and 0.25) |
|---|---|---|---|
| Held-out run 1 (GATES.md) | -0.037 | 2/39 | FAIL |
| Held-out run 2 (GATES.md) | +0.042 | 5/59 | FAIL |
| Real public contracts (this run) | +0.056 | 19/91 | FAIL |

The lift is positive here, which run 1 did not show, and it is the largest of the three. It is still below +0.10, and the model recovers about one in five rules-only misses. The model also adds false positives: CUAD detections rise from 161 to 182 (11 true, 10 false), so precision falls from 0.814 to 0.780. The model changed no result on four items (CUAD arbitration_jurisdiction and termination_kill_fee, CLAUDETTE arbitration_jurisdiction and liability_cap). The conclusion stays "rules suffice, with a small model gain". This is one run on one sample and the interval on the lift was not computed.

## Where the tool misses

The full list (72 units: CUAD 37, ContractNLI 7, CLAUDETTE 28) is in `docs/eval/REAL-CONTRACT-MISSES.md`. Patterns visible in the tables, not tested further:

- Employment non-compete and non-solicit mostly miss on commercial contracts (non-compete 2/9, non-solicit 3/7). The employment checklist was written for employment contracts and these CUAD documents are distribution, licence and development agreements.
- IP assignment misses 5 of 11 and localises 2 of 6.
- CLAUDETTE unilateral change misses 18 of 46. The CLAUDETTE text is lower-cased and tokenised, which may play a part; this was not tested.
- ContractNLI data_sharing localises 3 of 9 detected units.
- CUAD termination for convenience has 16 true detections and 20 detections on contracts without a labelled convenience clause. The tool's termination item is broader than the CUAD label, which is why this mapping was flagged as approximate.

## Corrections suggested (not applied)

Per the protocol, nothing was changed on this data. Candidate fixes for a separate improvement pass on different documents: add employment-style non-compete and non-solicit phrasing used in commercial agreements; widen IP assignment patterns; add lower-cased and tokenised-text handling for terms-of-service unilateral-change wording; split termination into convenience versus cause. Any re-measurement needs a fresh pre-registered sample outside the dev slice and this measured sample.

## Limits

- Intervals are Wilson on units, not documents. Units from one document are correlated.
- CUAD precision is understated for auto_renewal (CUAD labels non-automatic renewals too) and for the approximate mappings. CLAUDETTE precision is not computed.
- The datasets are English, mostly US documents. They test whether the checklists generalise, not whether the tool works on Indian consumer documents, which the earlier held-out sets covered.
- The run metadata field `head` holds 2f08e12 although the runner was committed first as 23109d3; the tool files are identical at both commits.
- The selfscan test failure noted at protocol time (untracked worktree `.worktrees/xray-compare-sample`) was not touched; see the results commit for the test run.

## Files

- Protocol: `docs/eval/EXTERNAL-BENCHMARK-PROTOCOL.md`; sample: `eval/external-benchmark/SAMPLE.json`
- Runner: `eval/external-benchmark/run-external.cjs`; summary script: `eval/external-benchmark/summarize.cjs`
- Results: `eval/external-benchmark/results/external-run.json` (unit-level), `external-summary.json`, `external-tables.md`
- Misses: `docs/eval/REAL-CONTRACT-MISSES.md`
