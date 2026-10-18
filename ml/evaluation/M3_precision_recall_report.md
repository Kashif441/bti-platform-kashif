# M3/M4/M5 Model Evaluation Report
**BTI Platform — Insider Threat Detection**

---

## Models Trained

| Model | Architecture | Dataset | Training Mode | AUROC |
|-------|-------------|---------|---------------|-------|
| Isolation Forest | 200 estimators, contamination=0.01 | CERT r6.2 | Unsupervised | **0.8813** |
| LSTM Autoencoder | Encoder(64) → Decoder(64), window=10, Attention | CERT r6.2 | Unsupervised | **0.8048** |
| XGBoost Classifier | 200 estimators, max_depth=6, scale_pos_weight=20 | CERT r4.2 | Supervised | **0.7941** |

> **Production inference priority:** LSTM reconstruction error is the primary anomaly score.
> XGBoost acts as tabular fallback when no sequence is available (new users, single-event evaluations).
> Isolation Forest is used for SHAP TreeExplainer initialization only — not in risk scoring.

---

## Feature Set (13 CERT Features)

| Feature | Source Signal | Description |
|---------|--------------|-------------|
| `login_count` | logon.csv | Total logins per user per day |
| `after_hours_logins` | logon.csv | Logins outside 09:00–18:00 |
| `logoff_count` | logon.csv | Total logoffs per user per day |
| `file_ops_count` | file.csv | File read/write/copy operations |
| `exe_file_count` | file.csv | Executable files accessed (.exe/.bat/.ps1) |
| `http_count` | http.csv | Total HTTP requests |
| `unique_urls` | http.csv | Distinct URLs visited |
| `device_events` | device.csv | USB/removable media events |
| `emails_sent` | email.csv | Outgoing emails |
| `emails_after_hours` | email.csv | Emails sent outside working hours |
| `avg_attachments` | email.csv | Average attachment count per email |
| `session_ratio` | derived | logoff_count / max(login_count, 1) |
| `after_hrs_ratio` | derived | after_hours_logins / max(login_count, 1) |

---

## AUROC Results

| Model | AUROC | Dataset | Training Mode | Role in Production |
|-------|-------|---------|---------------|--------------------|
| Isolation Forest | **0.8813** | CERT r6.2 | Unsupervised | SHAP TreeExplainer init only |
| LSTM Autoencoder | **0.8048** | CERT r6.2 | Unsupervised | Primary anomaly scorer (Signal A) |
| XGBoost Classifier | **0.7941** | CERT r4.2 | Supervised | Tabular fallback scorer (Signal A) |

---

## XGBoost Classifier — Training Details

| Parameter | Value |
|-----------|-------|
| n_estimators | 200 |
| max_depth | 6 |
| learning_rate | 0.1 |
| scale_pos_weight | 20 (handles class imbalance, insider ratio ~4.7%) |
| Dataset | CERT r4.2 |
| Scaler | StandardScaler |
| Train/Test split | 80/20 stratified |
| Precision (insider class) | 0.22 |
| Recall (insider class) | 0.47 |
| AUROC | **0.7941** |

Top feature importances:

| Feature | Importance |
|---------|-----------|
| `device_events` | 0.33 |
| `login_count` | 0.19 |
| `file_ops_count` | 0.17 |
| `after_hours_logins` | 0.09 |

> Low precision (0.22) is expected for extreme class imbalance (insider ratio ~4.7%). AUROC and recall are the
> primary evaluation metrics for insider threat detection.

---

## LSTM Autoencoder — Training Details

| Parameter | Value |
|-----------|-------|
| Window size | 10 days |
| Encoder LSTM units | 64 |
| Decoder LSTM units | 64 |
| Attention layer | Yes |
| Dropout | 0.2 |
| Optimizer | Adam |
| Loss | MSE |
| Dataset | CERT r6.2 |
| Early stopping patience | 5 epochs |
| Best val_loss | 0.001138 |
| Anomaly threshold | 0.1002 (from lstm_threshold.json) |
| AUROC | **0.8048** |

---

## Isolation Forest — Training Details

| Parameter | Value |
|-----------|-------|
| n_estimators | 200 |
| contamination | 0.01 |
| random_state | 42 |
| Dataset | CERT r6.2 |
| Scaler | StandardScaler |
| AUROC | **0.8813** |

> Isolation Forest achieves the highest AUROC (0.8813) but is not used in live risk scoring because
> it cannot produce calibrated probabilities — only binary outlier flags. It is retained for SHAP
> TreeExplainer initialization which requires a tree-based model.

---

## Multi-Signal Fusion (M4 Risk Engine)

```
R = α·A + β·B + γ·C + δ·D
P = sigmoid(R)
Score = P × 100  (0–100 integer)
```

| Signal | Weight | Source |
|--------|--------|--------|
| A — ML Anomaly | α = 0.40 | LSTM score (or XGBoost fallback) |
| B — Baseline Deviation | β = 0.35 | Z-score vs 14-day rolling mean |
| C — Context Indicators | γ = 0.15 | 5 binary flags (off-hours, privileged, termination, etc.) |
| D — Asset Tier | δ = 0.10 | TIER1=1.0, TIER2=0.75, TIER3=0.50 |

Risk bands: CRITICAL (≥80), HIGH (60–79), MEDIUM (40–59), LOW (<40)

Weights are configurable via `PUT /api/v1/risk/weights` and persisted to Redis across restarts.

---

## Artifacts

| File | Size | Description |
|------|------|-------------|
| `backend/app/ml_artifacts/xgb_model.pkl` | 117 KB | XGBoost classifier (supervised, CERT r4.2) |
| `backend/app/ml_artifacts/xgb_scaler.pkl` | 911 B | StandardScaler for XGBoost features |
| `backend/app/ml_artifacts/isolation_forest_retrained.pkl` | 1.48 MB | Isolation Forest (CERT r6.2, SHAP init only) |
| `backend/app/ml_artifacts/if_scaler_retrained.pkl` | 1.2 KB | StandardScaler for IF |
| `backend/app/ml_artifacts/lstm_model.keras` | 3.08 MB | LSTM Autoencoder with Attention (CERT r6.2) |
| `backend/app/ml_artifacts/lstm_scaler.pkl` | 1.6 KB | MinMaxScaler for LSTM features |
| `backend/app/ml_artifacts/lstm_threshold.json` | 797 B | Threshold=0.1002, LSTM AUROC=0.8048 |
| `backend/app/ml_artifacts/feature_columns.json` | 256 B | 13 feature names (canonical order) |

---

## Training Scripts

| Script | Location | Status |
|--------|----------|--------|
| `train_isolation_forest.py` | `ml/notebooks/` | Functional (7.6 KB) |
| `train_lstm.py` | `ml/notebooks/` | Functional (11.2 KB) |
| `kaggle_xgboost_training.py` | `ml/notebooks/` | Functional (14.7 KB) |
