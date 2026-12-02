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

### Weak-mapping rows versus the rest (rules+model)
| Dataset | Rows | Gold present | Recall | Precision |
|---|---|---|---|---|
| CUAD | weak (approximate) mappings | 64 | 0.766 [0.649, 0.853] (49/64) | 0.700 [0.585, 0.795] (49/70) |
| CUAD | other mappings | 115 | 0.809 [0.727, 0.870] (93/115) | 0.830 [0.750, 0.889] (93/112) |
| ContractNLI | weak (approximate) mappings | 25 | 0.720 [0.524, 0.857] (18/25) | 0.900 [0.699, 0.972] (18/20) |
| ContractNLI | other mappings | 2 | 1.000 [0.342, 1.000] (2/2) | 0.667 [0.208, 0.939] (2/3) |
| CLAUDETTE | other mappings | 135 | 0.793 [0.717, 0.852] (107/135) | not reported |

### EXT-4: model lift on all gold-present units
| Gold-present units | Rules-only recall | Rules+model recall | Lift | Rules-only misses | Recovered by model | Recovered share |
|---|---|---|---|---|---|---|
| 341 | 0.733 [0.684, 0.777] (250/341) | 0.789 [0.742, 0.829] (269/341) | +0.056 | 91 | 19 | 0.209 |

### Verdicts against the pre-registered pass marks
| Mark | Verdict |
|---|---|
| EXT-1 CUAD | PASS |
| EXT-2 CUAD | PASS |
| EXT-3 CUAD | PASS |
| EXT-1 ContractNLI | PASS |
| EXT-2 ContractNLI | PASS |
| EXT-3 ContractNLI | PASS |
| EXT-1 CLAUDETTE | PASS |
| EXT-3 CLAUDETTE | PASS |
| EXT-4 | FAIL |
