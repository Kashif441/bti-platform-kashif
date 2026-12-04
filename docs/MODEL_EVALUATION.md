# Model Evaluation - Confusion Matrices & Metrics

> Source: saved cell outputs in `ml/notebooks/xgboost-insider-threat-classifier (1).ipynb`,
> `ml/notebooks/lstm-auto-encoder.ipynb`, and `ml/notebooks/m3-eda-feature-engineering (2).ipynb`.
> Last compiled: 2026-12-03.

## Confusion matrix reference

| Term | Meaning | Example (insider threat detection) |
|------|---------|-------------------------------------|
| True Positive (TP) | Correctly predicted insider threat | Insider detected as insider |
| True Negative (TN) | Correctly predicted normal user | Normal user classified as normal |
| False Positive (FP) | Normal user incorrectly flagged as insider | Innocent user flagged as suspicious |
| False Negative (FN) | Insider incorrectly classified as normal | Actual insider goes undetected |

|                | Predicted Positive | Predicted Negative |
|----------------|---------------------|---------------------|
| **Actual Positive** | TP | FN |
| **Actual Negative** | FP | TN |

**Metrics used below**

- **Accuracy** - overall percentage of correct predictions.
- **Precision** - of users flagged as threats, how many actually were threats.
- **Recall (Sensitivity)** - of actual threats, how many were detected.
- **F1-score** - balance between precision and recall.
- **Specificity** - how many normal users were correctly identified.
- **False Positive Rate** - how many normal users were incorrectly flagged.
- **ROC-AUC** - how well the model separates positive and negative classes.
- **PR-AUC** - precision-recall performance, especially useful with highly imbalanced data.

---

## 1. XGBoost Insider Threat Classifier - CERT r4.2

Test set: 65,114 rows (2,662 insider / 62,452 normal).

> This notebook only printed a `classification_report`, not a raw confusion matrix. The counts
> below are derived from its precision/recall/support values, so expect small rounding error
> against the notebook's own stated 0.91 accuracy.

|                  | Predicted Normal | Predicted Insider |
|------------------|-------------------|---------------------|
| **Actual Normal**  | TN = 58,080 | FP = 4,372 |
| **Actual Insider** | FN = 1,411  | TP = 1,251 |

| Metric | Value |
|--------|-------|
| Accuracy | 0.911 |
| Precision (Insider) | 0.222 |
| Recall / Sensitivity | 0.470 |
| F1-score | 0.302 |
| Specificity | 0.930 |
| False Positive Rate | 0.070 |
| ROC-AUC | 0.794 |
| PR-AUC | not computed in this notebook |

---

## 2. LSTM Autoencoder - CERT r6.2

Test set: 271,144 sequences (115 insider / 271,029 normal). Raw confusion matrix printed by the notebook:

```
[[257225  13804]
 [    67     48]]
```

|                  | Predicted Normal | Predicted Insider |
|------------------|-------------------|---------------------|
| **Actual Normal**  | TN = 257,225 | FP = 13,804 |
| **Actual Insider** | FN = 67      | TP = 48 |

| Metric | Value |
|--------|-------|
| Accuracy | 0.949 |
| Precision (Insider) | 0.003 |
| Recall / Sensitivity | 0.417 |
| F1-score | 0.007 |
| Specificity | 0.949 |
| False Positive Rate | 0.051 |
| ROC-AUC | 0.805 |
| PR-AUC | 0.004 |

---

## 3. Isolation Forest - CERT r6.2

Full dataset: 1,394,010 rows (66 insider / 1,393,944 normal). Raw confusion matrix printed by the notebook:

```
[[1393804     140]
 [     66       0]]
```

|                  | Predicted Normal | Predicted Insider |
|------------------|-------------------|---------------------|
| **Actual Normal**  | TN = 1,393,804 | FP = 140 |
| **Actual Insider** | FN = 66        | TP = 0 |

| Metric | Value |
|--------|-------|
| Accuracy | 0.9999 |
| Precision (Insider) | 0.00 |
| Recall / Sensitivity | 0.00 |
| F1-score | 0.00 |
| Specificity | 0.9999 |
| False Positive Rate | 0.0001 |
| ROC-AUC | 0.881 |
| PR-AUC | not computed in this notebook |

---

## Interpretation

ROC-AUC alone is misleading here: Isolation Forest has the highest ROC-AUC (0.881) but recall = 0
at its chosen operating threshold - it caught zero actual insiders. XGBoost has the lowest ROC-AUC
of the three but is the only model with usable precision/recall, catching ~47% of insiders. All
three models are trained against extreme class imbalance (insider ratio from ~0.005% to ~4.7%
depending on dataset version and labeling), which is why PR-AUC and recall matter more here than
accuracy or ROC-AUC alone.
