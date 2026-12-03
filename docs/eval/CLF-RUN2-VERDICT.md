# Feature A, run 2: verdict (AMENDMENT 8)

Generated from eval/clf/results/clf-cv2.json (raw, committed untouched). Run 1 values are from eval/clf/results/clf-heldout.json (150 held-out documents).

**This is a pooled out-of-fold estimate by 5-fold nested cross-validation on the 305 training documents, not an independent held-out set** (no fresh CUAD documents exist: 150 + 305 + 55 = 510). Models were retrained per outer fold; thresholds were tuned on development folds only and frozen (FPX-A2-FREEZE, f5332af). Gate definitions and limits are unchanged from run 1.

| Gate | Limit | Run 1 | Run 1 result | Run 2 | Run 2 result |
|---|---|---|---|---|---|
| A1 | >= 0.1 | +0.1317 | pass | +0.1559 | pass |
| A2 | >= 0.25 | +0.5149 | pass | +0.5733 | pass |
| A3a | >= 0.6 | +0.7537 | pass | +0.7521 | pass |
| A3b | >= -0.05 | -0.0504 | FAIL | -0.0562 | FAIL |
| A3c | <= 0.5 | +0.3667 | pass | +0.4393 | pass |
| A4 | >= 0.5 | +0.6645 | pass | +0.6553 | pass |
| A5a | >= -0.02 | +0.0573 | pass | +0.0833 | pass |
| A5b | >= -0.05 | -0.0335 | pass | -0.0239 | pass |

Documents: 305 (run 1: 150). Units: 2440, gold-present 1129. Model-added detections: 310 (134 false).

Pooled recall: rules 0.7281, zero-shot 0.8007, classifier 0.8840. Pooled precision: rules 0.8083, zero-shot 0.7760, classifier 0.7521.

**Overall: does not pass; A3b failed.** Per AMENDMENT 8, the classifier is not shipped and the app keeps zero-shot. A3b failed by 0.0062 (run 1: 0.0004). Run 2 is final.
