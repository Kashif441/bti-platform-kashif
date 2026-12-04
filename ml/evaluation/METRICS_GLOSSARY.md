# ML Evaluation Metrics Glossary

Reference for interpreting the `evaluation_report.json` files in `isolation_forest/`, `lstm_autoencoder/`, and `xgboost/`.

## Confusion Matrix (Binary Classification)

| Term | Meaning | Example (Insider Threat Detection) |
|------|---------|-------------------------------------|
| **True Positive (TP)** | Correctly predicted insider threat | Insider detected as insider |
| **True Negative (TN)** | Correctly predicted normal user | Normal user classified as normal |
| **False Positive (FP)** | Normal user incorrectly flagged as insider | Innocent user flagged as suspicious |
| **False Negative (FN)** | Insider incorrectly classified as normal | Actual insider goes undetected |

### Confusion Matrix Layout

|  | Predicted Positive | Predicted Negative |
|---|---|---|
| **Actual Positive** | TP | FN |
| **Actual Negative** | FP | TN |

> Note: the `confusion_matrix.matrix` arrays in this project's `evaluation_report.json` files follow scikit-learn's `confusion_matrix(y_true, y_pred)` row/column order instead: `[[TN, FP], [FN, TP]]`, with Normal=0 listed first and Insider=1 second. Use the `legend` field in each report to confirm orientation.

## Important Evaluation Metrics

- **Accuracy:** Overall percentage of correct predictions.
- **Precision:** Of users flagged as threats, how many actually were threats?
- **Recall (Sensitivity):** Of actual threats, how many were detected?
- **F1-score:** Balance between precision and recall.
- **Specificity:** How many normal users were correctly identified?
- **False Positive Rate:** How many normal users were incorrectly flagged?
- **ROC-AUC:** How well the model separates positive and negative classes.
- **PR-AUC:** Precision-recall performance, especially useful with highly imbalanced datasets (relevant here since insiders are ~0.005%–4.7% of rows depending on the model/dataset).
