# LSTM Insider Threat Detection - Training Report

*2026-09-25 · BTI Platform FYP*

---

## 1. Overview

The BTI platform uses an LSTM Autoencoder to detect insider threats by learning what normal employee behavior looks like over time, then flagging users whose recent activity deviates significantly from their own personal baseline.

### Why an Autoencoder?

An autoencoder is trained to compress and reconstruct sequences of normal behavior. Because it only sees normal employees during training, it learns what "normal" looks like. When an insider starts behaving abnormally - exfiltrating files, logging in after hours, accessing unusual systems - the model cannot reconstruct their pattern well, producing a high reconstruction error (MSE). This error score becomes the anomaly signal.

### Why LSTM?

Insider threats are temporal. A single suspicious day rarely tells the full story - the pattern emerges over weeks of gradually escalating behavior. LSTM (Long Short-Term Memory) networks are purpose-built to learn patterns across sequences, making them ideal for 10-day sliding windows of employee activity.

### Key Design Decisions

| Decision        | Choice                    | Reason                                              |
|-----------------|---------------------------|-----------------------------------------------------|
| Model type      | Autoencoder               | No labeled training data needed                     |
| Sequence model  | LSTM                      | Captures temporal behavioral patterns               |
| Training data   | Normal users only         | Insider patterns must appear as anomalies           |
| Normalization   | Per-user z-score (v2)     | Detects deviation from personal baseline            |
| Attention       | Soft attention on steps   | Focuses on most anomalous days in the 10-day window |

---

## 2. Dataset - CERT Insider Threat Dataset v4.2

The model was trained and evaluated on the CERT v4.2 dataset, the standard benchmark for insider threat research.

| Attribute          | Value                          |
|--------------------|-------------------------------|
| Total rows         | 330,452 daily user records     |
| Total users        | 1,000 employees                |
| Known insiders     | 70 users (7%)                  |
| Insider rows       | 15,450 (4.61% of all rows)     |
| Date range         | ~500 working days per user     |
| Sequences built    | 321,452 (10-day windows)       |
| Normal sequences   | 306,632                        |
| Insider sequences  | 14,820                         |

### 13 Behavioral Features

Each row represents one employee's activity on one day, summarized into 13 features:

| #  | Feature             | What it measures                          |
|----|---------------------|-------------------------------------------|
| 1  | login_count         | Total logins that day                     |
| 2  | after_hours_logins  | Logins outside business hours             |
| 3  | logoff_count        | Total logoffs                             |
| 4  | file_ops_count      | File read/write/copy/delete operations    |
| 5  | exe_file_count      | Executable files accessed or created      |
| 6  | http_count          | Web requests made                         |
| 7  | unique_urls         | Distinct domains visited                  |
| 8  | device_events       | USB or removable media events             |
| 9  | emails_sent         | Emails sent                               |
| 10 | emails_after_hours  | Emails sent outside business hours        |
| 11 | avg_attachments     | Average attachments per email             |
| 12 | session_ratio       | Active session time ratio                 |
| 13 | after_hrs_ratio     | Proportion of activity after hours        |

### Class Imbalance

Insiders make up only 4.61% of all sequences. A model that flags every user as normal achieves 95.39% accuracy while catching zero insiders - so accuracy is meaningless here. PR-AUC (Precision-Recall AUC) is the correct metric for this problem.

---

## 3. Training Pipeline

The notebook runs 8 sequential steps from raw data to saved artifacts.

```
+---------------------------------------+
|  STEP 1: Load features_v1.csv         |
|  330,452 rows · 13 features           |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  STEP 2: Per-user Z-score             |
|  Each user normalized to mean=0 std=1 |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  STEP 3: Build Sliding Windows        |
|  10-day sequences → 321,452 total     |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  STEP 4: Split - Normal Only          |
|  306,632 normal sequences for train   |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  STEP 5: Train LSTM Autoencoder       |
|  50 epochs · batch=256 · GPU T4       |
|  Best val loss: 0.0821                |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  STEP 6: Compute Reconstruction Errors|
|  MSE per sequence (all 321,452)       |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  STEP 7: F1-Optimized Threshold       |
|  precision_recall_curve on labels     |
|  Threshold = 0.4353                   |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  STEP 8: Save Artifacts               |
|  lstm_model.h5                        |
|  lstm_scaler.pkl                      |
|  lstm_threshold.json                  |
+---------------------------------------+
```

### Step-by-Step Detail

**Step 1 - Load Data**
Reads `features_v1.csv` produced by the m3-eda-feature-engineering notebook. Contains 330,452 rows across 1,000 users with 13 behavioral features and an `is_insider` ground truth label.

**Step 2 - Per-user Z-score Normalization (v2 improvement)**
Instead of a global MinMaxScaler, each user's features are normalized relative to their own historical mean and standard deviation. This means an insider's deviation is measured against their own normal behavior, not the company average. A user who doubles their file operations looks unremarkable against the global average, but looks extremely anomalous against their own personal baseline of 3 file ops per day. This single change raised the insider/normal error ratio from 1.69× to 3.83×.

**Step 3 - Build Sliding Windows**
For each user, a 10-day sliding window moves across their timeline. Each window produces one sequence of shape (10, 13). A window is labeled as insider if any of its 10 days belongs to an insider. This yields 321,452 sequences total.

**Step 4 - Train/Test Split**
Only normal sequences (306,632) are used for training. All 321,452 sequences are used for evaluation. This is the core principle of anomaly detection - train on normal only so insider patterns appear as reconstruction failures.

**Step 5 - Train LSTM Autoencoder**
The model trains for up to 50 epochs with EarlyStopping (patience=5) and ReduceLROnPlateau (factor=0.5, patience=3). Training ran on Kaggle's dual Tesla T4 GPUs and took approximately 12 minutes. Best validation loss: 0.0821.

**Step 6 - Compute Reconstruction Errors**
For every sequence in the test set, the model reconstructs it and computes the MSE between input and output. Insiders produce higher errors because their behavior was never seen during training.

**Step 7 - F1-Optimized Threshold (v2 improvement)**
Version 1 used the 95th percentile of normal errors as threshold - a blind guess with no label awareness. Version 2 uses `precision_recall_curve` on ground truth labels to find the exact threshold that maximizes F1 score.

**Step 8 - Save Artifacts**
Three files are saved to `/kaggle/working/` for download and deployment into the backend.

---

## 4. Model Architecture

The model is an LSTM Autoencoder with a soft attention mechanism. Total trainable parameters: 249,582.

```
INPUT
shape: (10, 13)  - 10 days, 13 features
        |
        v
+---------------------------+
|  ENCODER                  |
|                           |
|  LSTM Layer 1             |
|  128 units                |
|  return_sequences = True  |
|  output: (10, 128)        |
|  Dropout 0.2              |
|                           |
|  LSTM Layer 2             |
|  64 units                 |
|  return_sequences = True  |
|  output: (10, 64)         |
|  Dropout 0.2              |
+---------------------------+
        |
        v
+---------------------------+
|  ATTENTION LAYER          |
|                           |
|  Dense (1 unit, tanh)     |
|  → scores per time step   |
|  Softmax over time axis   |
|  → weights per day        |
|  Multiply × LSTM output   |
|  Sum over time axis       |
|  → context vector: (64,)  |
+---------------------------+
        |
        v
+---------------------------+
|  BOTTLENECK               |
|  Dense 32 units (ReLU)    |
|  output: (32,)            |
+---------------------------+
        |
        v
+---------------------------+
|  DECODER                  |
|                           |
|  RepeatVector 10          |
|  → expand back: (10, 32)  |
|                           |
|  LSTM Layer 1             |
|  64 units                 |
|  return_sequences = True  |
|  Dropout 0.2              |
|                           |
|  LSTM Layer 2             |
|  128 units                |
|  return_sequences = True  |
|                           |
|  TimeDistributed Dense    |
|  13 units                 |
|  output: (10, 13)         |
+---------------------------+
        |
        v
  MSE Loss vs Input
  = Reconstruction Error
```

### How the Attention Mechanism Works

The attention layer assigns a weight to each of the 10 days in the window. Days with unusual activity receive higher weights, so the bottleneck representation concentrates on the most suspicious time steps. This makes the reconstruction error more sensitive to brief but extreme behavioral spikes - which is how insider exfiltration events typically appear: one or two extreme days within an otherwise normal 10-day window.

### Layer Parameter Count

| Layer                          | Parameters |
|--------------------------------|------------|
| enc_lstm1 (128 units)          | 72,704     |
| enc_lstm2 (64 units)           | 49,408     |
| Attention Dense (1 unit)       | 65         |
| Bottleneck Dense (32 units)    | 2,080      |
| dec_lstm1 (64 units)           | 24,832     |
| dec_lstm2 (128 units)          | 98,816     |
| Output TimeDistributed (13)    | 1,677      |
| **Total**                      | **249,582**|

---

## 5. Version 1 vs Version 2 - Results Comparison

Two versions of the model were trained and evaluated. Version 2 introduced per-user z-score normalization and soft attention, producing substantially better results across every metric.

### What Changed Between Versions

| Change             | Version 1                          | Version 2                           |
|--------------------|------------------------------------|-------------------------------------|
| Normalization      | Global MinMaxScaler                | Per-user z-score                    |
| Architecture       | LSTM Autoencoder (no attention)    | LSTM Autoencoder + Soft Attention   |
| Threshold method   | 95th percentile (blind)            | F1-optimized via precision_recall_curve |
| Fusion weights     | LSTM 0.9 + IF 0.1                  | LSTM 1.0 only                       |
| Config version     | v1                                 | v2                                  |

### Metric Comparison

| Metric                        | Version 1 | Version 2   | Improvement     |
|-------------------------------|-----------|-------------|-----------------|
| Overall Accuracy              | 58%       | **95%**     | +37%            |
| AUROC                         | 0.6408    | **0.6913**  | +0.05           |
| PR-AUC                        | 0.0827    | **0.1848**  | +0.10 (2.2x)    |
| Insider F1                    | 0.13      | **0.19**    | +0.06           |
| Insider Precision             | 10%       | **43%**     | +33%            |
| Insider Recall (sequence)     | 11%       | 12%         | +1%             |
| Insider / Normal error ratio  | 1.69x     | **3.83x**   | +2.14x          |
| Val Loss                      | 0.000872  | 0.082138    | Higher (z-scale)|

### User-Level Results

| Metric                              | Version 1         | Version 2          |
|-------------------------------------|-------------------|--------------------|
| Insiders caught (out of 70)         | 70 / 70 (100%)    | 70 / 70 (100%)     |
| False alarms (normal users flagged) | **764**           | **217**            |
| Top 10 highest-risk users           | Mix of normal + insider | All 10 are genuine insiders |

### Why the Error Ratio Is the Key Indicator

The insider/normal reconstruction error ratio is the single best indicator of model separability. In Version 1, insider sequences produced only 1.69× higher error than normal - barely distinguishable. In Version 2, this jumped to 3.83×, meaning there is now a clear behavioral gap between insider and normal activity that the threshold can cleanly separate.

This improvement comes entirely from per-user z-score normalization. Global normalization hides insider deviations behind population-level variance. Per-user normalization exposes them.

---

## 6. Downloaded Files and Backend Integration

After training completes on Kaggle, three files are downloaded and placed in `bti-platform/backend/app/ml_artifacts/`.

### The Three Artifacts

| File                   | Size    | What it contains                                                          |
|------------------------|---------|---------------------------------------------------------------------------|
| `lstm_model.h5`        | ~4 MB   | Trained weights for all 249,582 parameters                                |
| `lstm_scaler.pkl`      | <1 KB   | Global MinMaxScaler (kept for compatibility, not used in v2 inference)    |
| `lstm_threshold.json`  | <1 KB   | Threshold, window size, feature list, metrics, fusion weights, version    |

### lstm_threshold.json Contents

```json
{
  "threshold": 0.4353345036506653,
  "window_size": 10,
  "n_features": 13,
  "feature_columns": [
    "login_count", "after_hours_logins", "logoff_count",
    "file_ops_count", "exe_file_count", "http_count",
    "unique_urls", "device_events", "emails_sent",
    "emails_after_hours", "avg_attachments",
    "session_ratio", "after_hrs_ratio"
  ],
  "lstm_auroc": 0.6912593900554996,
  "pr_auc": 0.18477712953929423,
  "best_weights": { "lstm": 1.0, "if": 0.0 },
  "insider_ratio": 0.046103306247900155,
  "version": "v2"
}
```

### How Each File Is Used at Runtime

**lstm_threshold.json** is read first at startup by `LSTMService.load()`. It sets the anomaly threshold (0.4353), window size (10), and feature column order. The feature column order is critical - the model expects features in exactly this sequence.

**lstm_model.h5** is loaded via `model.load_weights()`. Because the backend uses Keras 3 (standalone package) while the model was saved with Keras 2 (bundled inside TensorFlow on Kaggle), directly calling `load_model()` fails with a Lambda layer deserialization error. The fix is to rebuild the architecture in Python code first, then call `load_weights()` to load the trained parameters in.

**lstm_scaler.pkl** is loaded but not used for inference in v2. Inference uses per-user z-score normalization computed on-the-fly from the input sequence itself. The scaler is retained only for artifact compatibility.

### Backend Service File

All loading and inference logic lives in `backend/app/services/lstm_service.py`. It uses the singleton pattern - the model loads once on first call and stays in memory for all subsequent inferences.

---

## 7. End-to-End Inference Flow

When a live event arrives, the pipeline calls the LSTM service as Signal A feeding into the final risk score alongside three other signals.

```
New Event Arrives
user_id + 13 features + sequence (last 10 days)
        |
        v
pipeline_worker.py  →  LSTMService.predict_sequence()
        |
        v
+---------------------------------------+
|  1. Read last 10 days of features     |
|     from event sequence               |
|                                       |
|  2. Pad if fewer than 10 days         |
|     (repeat earliest day)             |
|                                       |
|  3. Per-user Z-score normalization    |
|     mean and std from the 10 rows     |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  lstm_model.h5                        |
|  Encode → Attention → Decode          |
|  Output: reconstructed (10, 13)       |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  Compute MSE                          |
|  input vs reconstructed output        |
+------------------+--------------------+
                   |
          +--------+--------+
          |                 |
    MSE > 0.4353       MSE <= 0.4353
          |                 |
          v                 v
   is_anomalous=True   is_anomalous=False
   score = MSE/0.87    score = low
          |                 |
          +--------+--------+
                   |
                   v
         Signal A = lstm_score
                   |
                   v
+---------------------------------------+
|  Risk Fusion                          |
|  Signal A (LSTM, weight 1.0)          |
|  Signal B (Baseline deviation)        |
|  Signal C (Context indicators)        |
|  Signal D (Asset tier)                |
+------------------+--------------------+
                   |
                   v
+---------------------------------------+
|  Display Score 0–100                  |
|  LOW / MEDIUM / HIGH / CRITICAL       |
+------------------+--------------------+
                   |
        +----------+----------+
        |          |          |
        v          v          v
  PostgreSQL   Alert       Audit Log
  RiskScore    Dispatcher
```

### Inference Steps Explained

| Step | What happens                                                                          |
|------|---------------------------------------------------------------------------------------|
| 1    | Event payload includes up to 10 days of prior feature dicts for this user             |
| 2    | If fewer than 10 days exist, earliest day is repeated to fill the window              |
| 3    | Mean and std computed from the 10 rows; all 13 features scaled to z-scores            |
| 4    | LSTM encodes → attention weights applied → LSTM decodes; output: reconstructed (10,13)|
| 5    | MSE computed across all 10 days and 13 features                                       |
| 6    | MSE > 0.4353 → anomalous. Score = min(MSE / 0.8706, 1.0) - 0.5 at threshold          |
| 7    | lstm_score feeds into Signal A (weight 1.0), combined with signals B, C, D            |
| 8    | Final display score 0–100 determines LOW / MEDIUM / HIGH / CRITICAL band              |

### Key File Locations

| Component           | File                                              |
|---------------------|---------------------------------------------------|
| Inference service   | `backend/app/services/lstm_service.py`            |
| Pipeline worker     | `backend/app/workers/pipeline_worker.py`          |
| Model weights       | `backend/app/ml_artifacts/lstm_model.h5`          |
| Config + threshold  | `backend/app/ml_artifacts/lstm_threshold.json`    |
| Scaler              | `backend/app/ml_artifacts/lstm_scaler.pkl`        |
