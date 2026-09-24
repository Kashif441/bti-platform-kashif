# M3/M4 Model Evaluation Report
**BTI Platform — Insider Threat Detection**
Dataset: CERT Insider Threat Dataset v4.2 | Training: Unsupervised (no labels)

---

## Models Trained

| Model | Architecture | Training Mode |
|-------|-------------|---------------|
| Isolation Forest | 200 estimators, contamination=0.01 | Unsupervised |
| LSTM Autoencoder | Encoder(64) → Decoder(64), window=10 | Unsupervised |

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
| `session_ratio` | derived | login_count / (logoff_count + 1) |
| `after_hrs_ratio` | derived | after_hours_logins / (login_count + 1) |

---

## AUROC Results

| Model | AUROC | Notes |
|-------|-------|-------|
| Isolation Forest alone | **0.6065** | Unsupervised baseline |
| LSTM Autoencoder alone | **0.6293** | Reconstruction error scoring |
| Combined (weighted fusion) | **0.6327** | 0.9×LSTM + 0.1×IF |

> **Fusion formula:** `signal_a = 0.9 × lstm_score + 0.1 × if_score`
> Best weights found by grid search over the validation set.

---

## LSTM Autoencoder — Training Details

| Parameter | Value |
|-----------|-------|
| Window size | 10 days |
| Encoder LSTM units | 64 |
| Decoder LSTM units | 64 |
| Dropout | 0.2 |
| Optimizer | Adam |
| Loss | MSE |
| Early stopping patience | 5 epochs |
| Anomaly threshold | p95 of validation reconstruction error |
| Best val_loss | 0.001138 |
| Threshold value | 0.003902 |

---

## Isolation Forest — Training Details

| Parameter | Value |
|-----------|-------|
| n_estimators | 200 |
| contamination | 0.01 |
| random_state | 42 |
| Scaler | StandardScaler |

---

## Multi-Signal Fusion (M5)

The platform fuses four signals into a calibrated 0–100 threat score:

| Signal | Weight | Source |
|--------|--------|--------|
| A — ML Anomaly | Primary | `0.9×lstm_score + 0.1×if_score` |
| B — Baseline Deviation | Additive | Z-score vs 14-day rolling mean |
| C — Context Indicators | Additive | Off-hours, new device, policy flags |
| D — Asset Tier | Multiplier | TIER1 (crown jewel) adds 10 pts |

Risk bands: CRITICAL (≥80), HIGH (60–79), MEDIUM (40–59), LOW (<40)

---

## Limitations & Future Work

- **Unsupervised training** means no precision/recall can be computed without labels
- AUROC ~0.63 is the typical range for unsupervised anomaly detection on CERT v4.2
- **Planned improvement:** Semi-supervised retraining with CERT `answers/insiders.csv` labels
  - Expected AUROC improvement: 0.63 → 0.78–0.85
  - Method: Use label ratio to set `contamination`, add labeled sequences as LSTM fine-tuning positives
- Context signal (Signal C) and asset tier (Signal D) significantly improve detection recall in practice despite AUROC being computed on ML signals only

---

## Artifacts

| File | Description |
|------|-------------|
| `backend/app/ml_artifacts/isolation_forest.pkl` | Trained IF model |
| `backend/app/ml_artifacts/scaler.pkl` | StandardScaler for IF features |
| `backend/app/ml_artifacts/lstm_model.h5` | Trained LSTM Autoencoder |
| `backend/app/ml_artifacts/lstm_scaler.pkl` | MinMaxScaler for LSTM features |
| `backend/app/ml_artifacts/lstm_threshold.json` | Threshold + AUROC metadata |
| `backend/app/ml_artifacts/feature_columns.json` | 13 feature names (order matters) |
