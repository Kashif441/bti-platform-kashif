# 🚀 BTI Platform — Day 3 Sprint Guide
**Date:** 2026-09-15 (Day 3 of 15)  
**Theme:** M1 Log Ingestion + LSTM Training + S3 Setup  
**Goal:** LSTM model trained and saved. Log ingestion pipeline working. S3 uploads working.

---

## Developer Task Overview

| Developer | Focus | End-of-Day Deliverable |
|-----------|-------|------------------------|
| **Moueed (M)** | LSTM Autoencoder training on Kaggle | `lstm_model.h5` + `lstm_threshold.json` saved. AUROC > 0.85 |
| **Kashif (K)** | RabbitMQ + log ingestion pipeline | `POST /ingestion/logs/vpn` → row in `normalized_events` |
| **Hamza (H)** | MinIO S3 + Electron agent | S3 upload/list/presigned working. Electron detects file drops |

---

---

# 👤 MOUEED — LSTM Autoencoder Training

## What is an LSTM Autoencoder?

An LSTM Autoencoder learns the **normal pattern** of user behaviour over time.
- **Input:** Sequence of 10 daily feature vectors per user (shape: `10 × 13`)
- **Encoder:** Compresses the sequence into a hidden representation
- **Decoder:** Reconstructs the original sequence from hidden representation
- **Anomaly signal:** High **reconstruction error** = behaviour doesn't match normal pattern

```
Input (10 days × 13 features)
        ↓
    LSTM(128)    ← Encoder: learns compressed representation
        ↓
    LSTM(64)     ← Bottleneck: forces model to capture essence of normal
        ↓
  RepeatVector   ← Expand back to sequence length
        ↓
    LSTM(64)     ← Decoder: reconstructs the sequence
        ↓
  TimeDistributed(Dense(13))   ← Output: reconstructed feature vectors
        ↓
Reconstruction Error (MSE)    ← HIGH = anomalous day
```

---

## Environment: Kaggle Notebook (GPU T4)

> **Important:** Enable GPU in Kaggle → Settings → Accelerator → **GPU T4**  
> This reduces training from ~20 minutes to ~2 minutes.

---

## Complete Notebook — Cell by Cell

---

### Cell 1 — Imports & Setup

```python
import pandas as pd
import numpy as np
import json
import os
import gc
import warnings
warnings.filterwarnings('ignore')

import tensorflow as tf
from tensorflow.keras.models import Model, load_model
from tensorflow.keras.layers import (Input, LSTM, Dense, RepeatVector, 
                                      TimeDistributed, Dropout)
from tensorflow.keras.callbacks import EarlyStopping, ReduceLROnPlateau
from tensorflow.keras.optimizers import Adam
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import MinMaxScaler
import matplotlib.pyplot as plt

# Check GPU
print("TensorFlow version:", tf.__version__)
print("GPU available:", tf.config.list_physical_devices('GPU'))
print("Num GPUs:", len(tf.config.list_physical_devices('GPU')))
```

---

### Cell 2 — Load features_v1.csv (from Day 2)

```python
# Load the feature matrix we built in Day 2
features = pd.read_csv('/kaggle/working/features_v1.csv')
features['day'] = pd.to_datetime(features['day'])

print("Shape:", features.shape)
print("Users:", features['user'].nunique())
print("Insiders:", features['is_insider'].sum(), "rows |", 
      features[features['is_insider']==1]['user'].nunique(), "users")
print(features.head(3))
```

---

### Cell 3 — Prepare feature columns + scale

```python
# Load the feature column list saved in Day 2
with open('/kaggle/working/feature_columns.json') as f:
    FEATURE_COLS = json.load(f)

print("Feature columns:", FEATURE_COLS)
print("Count:", len(FEATURE_COLS))

# Use MinMaxScaler [0,1] — better for LSTM than StandardScaler
lstm_scaler = MinMaxScaler()

# Fit ONLY on normal users (unsupervised — don't let insider days bias the scaler)
normal_data = features[features['is_insider'] == 0][FEATURE_COLS]
lstm_scaler.fit(normal_data)

# Scale all data
features_scaled = features.copy()
features_scaled[FEATURE_COLS] = lstm_scaler.transform(features[FEATURE_COLS])

print("Scaling done. Value range check:")
print(features_scaled[FEATURE_COLS].describe().loc[['min','max']].round(3))
```

---

### Cell 4 — Build sliding window sequences

```python
WINDOW_SIZE = 10   # 10 consecutive days per sequence
N_FEATURES  = len(FEATURE_COLS)  # 13

def build_sequences(df, feature_cols, window_size=10):
    """
    For each user, build sliding windows of `window_size` consecutive days.
    Returns:
        sequences:  np.array shape (N, window_size, n_features)
        labels:     np.array shape (N,) — 1 if ANY day in window is insider
        user_days:  list of (user, last_day_in_window) for traceability
    """
    sequences = []
    labels    = []
    user_days = []
    
    for user, group in df.groupby('user'):
        group = group.sort_values('day').reset_index(drop=True)
        X = group[feature_cols].values
        y = group['is_insider'].values
        
        # Need at least window_size days
        if len(group) < window_size:
            continue
        
        for i in range(len(group) - window_size + 1):
            window_X = X[i : i + window_size]
            window_y = int(y[i : i + window_size].max())  # 1 if any day is insider
            last_day  = group.iloc[i + window_size - 1]['day']
            
            sequences.append(window_X)
            labels.append(window_y)
            user_days.append((user, last_day))
    
    return (np.array(sequences, dtype=np.float32),
            np.array(labels,    dtype=np.int32),
            user_days)

print("Building sequences...")
X_all, y_all, user_days = build_sequences(features_scaled, FEATURE_COLS, WINDOW_SIZE)

print(f"Total sequences:   {len(X_all):,}")
print(f"Sequence shape:    {X_all.shape}  (N × window × features)")
print(f"Normal sequences:  {(y_all==0).sum():,}")
print(f"Insider sequences: {(y_all==1).sum():,}")
```

---

### Cell 5 — Train/Test Split

```python
# Train ONLY on normal sequences (autoencoder learns normal patterns)
X_train = X_all[y_all == 0]
X_test  = X_all                  # evaluate on all (normal + insider)
y_test  = y_all

# Shuffle training data
idx = np.random.permutation(len(X_train))
X_train = X_train[idx]

print(f"Training set (normal only): {X_train.shape}")
print(f"Test set (all):             {X_test.shape}")
print(f"  Normal:  {(y_test==0).sum():,}")
print(f"  Insider: {(y_test==1).sum():,}")
```

---

### Cell 6 — Build LSTM Autoencoder Model

```python
def build_lstm_autoencoder(window_size, n_features):
    """
    Architecture from sprint plan:
    LSTM(128) → LSTM(64) → Dense(32) → Dense(15/n_features)
    Implemented as full sequence autoencoder with RepeatVector decoder.
    """
    inputs = Input(shape=(window_size, n_features), name='input')
    
    # ── Encoder ───────────────────────────────────────────────────────────
    x = LSTM(128, return_sequences=True,  name='encoder_lstm1')(inputs)
    x = Dropout(0.2,                      name='dropout1')(x)
    x = LSTM(64,  return_sequences=False, name='encoder_lstm2')(x)
    x = Dropout(0.2,                      name='dropout2')(x)
    encoded = Dense(32, activation='relu',name='bottleneck')(x)
    
    # ── Decoder ───────────────────────────────────────────────────────────
    x = RepeatVector(window_size,         name='repeat')(encoded)
    x = LSTM(64,  return_sequences=True,  name='decoder_lstm1')(x)
    x = Dropout(0.2,                      name='dropout3')(x)
    x = LSTM(128, return_sequences=True,  name='decoder_lstm2')(x)
    outputs = TimeDistributed(Dense(n_features), name='output')(x)
    
    model = Model(inputs=inputs, outputs=outputs, name='LSTM_Autoencoder')
    model.compile(
        optimizer=Adam(learning_rate=0.001),
        loss='mse'
    )
    return model

model = build_lstm_autoencoder(WINDOW_SIZE, N_FEATURES)
model.summary()
```

---

### Cell 7 — Train the Model

```python
callbacks = [
    EarlyStopping(
        monitor='val_loss',
        patience=5,          # stop if val_loss doesn't improve for 5 epochs
        restore_best_weights=True,
        verbose=1
    ),
    ReduceLROnPlateau(
        monitor='val_loss',
        factor=0.5,
        patience=3,
        min_lr=1e-6,
        verbose=1
    )
]

print("Training LSTM Autoencoder...")
print(f"Training on {len(X_train):,} normal sequences...")

history = model.fit(
    X_train, X_train,        # autoencoder: input = target
    epochs=50,
    batch_size=256,
    validation_split=0.1,    # 10% of normal sequences for validation
    callbacks=callbacks,
    verbose=1
)

print(f"\n✅ Training complete!")
print(f"   Best val_loss: {min(history.history['val_loss']):.6f}")
print(f"   Epochs trained: {len(history.history['loss'])}")
```

---

### Cell 8 — Plot Training History

```python
fig, axes = plt.subplots(1, 2, figsize=(14, 5))

# Loss curves
axes[0].plot(history.history['loss'],     label='Train Loss', color='steelblue')
axes[0].plot(history.history['val_loss'], label='Val Loss',   color='coral')
axes[0].set_title('Training vs Validation Loss', fontweight='bold')
axes[0].set_xlabel('Epoch')
axes[0].set_ylabel('MSE Loss')
axes[0].legend()
axes[0].grid(alpha=0.3)

# Zoom in (remove first epoch which is usually very high)
if len(history.history['loss']) > 2:
    axes[1].plot(history.history['loss'][1:],     color='steelblue', label='Train')
    axes[1].plot(history.history['val_loss'][1:], color='coral',     label='Val')
    axes[1].set_title('Loss Curve (Epoch 2+)', fontweight='bold')
    axes[1].set_xlabel('Epoch')
    axes[1].legend()
    axes[1].grid(alpha=0.3)

plt.tight_layout()
plt.savefig('/kaggle/working/lstm_training_history.png', dpi=120)
plt.show()
print("✅ Training history saved")
```

---

### Cell 9 — Compute Reconstruction Errors

```python
print("Computing reconstruction errors on all sequences...")

# Predict in batches to avoid OOM
BATCH = 1024
recon_errors = []

for i in range(0, len(X_test), BATCH):
    batch = X_test[i:i+BATCH]
    recon = model.predict(batch, verbose=0)
    # MSE per sequence: mean over all timesteps and features
    mse = np.mean(np.square(batch - recon), axis=(1, 2))
    recon_errors.extend(mse.tolist())
    
recon_errors = np.array(recon_errors)

print(f"Reconstruction error stats:")
print(f"  Normal   mean: {recon_errors[y_test==0].mean():.6f}")
print(f"  Normal   std:  {recon_errors[y_test==0].std():.6f}")
print(f"  Insider  mean: {recon_errors[y_test==1].mean():.6f}")
print(f"  Insider  std:  {recon_errors[y_test==1].std():.6f}")
print(f"  Ratio (insider/normal): {recon_errors[y_test==1].mean() / recon_errors[y_test==0].mean():.2f}×")
```

---

### Cell 10 — Set Anomaly Threshold + Evaluate

```python
# Threshold = 95th percentile of reconstruction error on NORMAL sequences
# Sequences above this threshold → flagged as anomalous
threshold = float(np.percentile(recon_errors[y_test == 0], 95))
print(f"Anomaly threshold (95th percentile of normal): {threshold:.6f}")

# Predict: 1 = anomalous (above threshold), 0 = normal
preds_lstm = (recon_errors > threshold).astype(int)

# Evaluate
from sklearn.metrics import classification_report, roc_auc_score, confusion_matrix

print("\n=== LSTM EVALUATION ===")
print(classification_report(y_test, preds_lstm, target_names=['Normal','Insider']))
auroc = roc_auc_score(y_test, recon_errors)
print(f"AUROC Score: {auroc:.4f}  (target: > 0.85)")
print(f"\nConfusion Matrix:")
print(confusion_matrix(y_test, preds_lstm))

# Plot reconstruction error distributions
fig, axes = plt.subplots(1, 2, figsize=(14, 5))

axes[0].hist(recon_errors[y_test==0], bins=100, alpha=0.7, 
             color='steelblue', label='Normal', density=True)
axes[0].hist(recon_errors[y_test==1], bins=100, alpha=0.7, 
             color='crimson',   label='Insider', density=True)
axes[0].axvline(threshold, color='orange', lw=2, linestyle='--', label=f'Threshold={threshold:.4f}')
axes[0].set_title('Reconstruction Error Distribution', fontweight='bold')
axes[0].set_xlabel('MSE Reconstruction Error')
axes[0].legend()

# ROC Curve
from sklearn.metrics import roc_curve
fpr, tpr, _ = roc_curve(y_test, recon_errors)
axes[1].plot(fpr, tpr, color='steelblue', lw=2, label=f'AUROC = {auroc:.4f}')
axes[1].plot([0,1],[0,1], 'k--', alpha=0.5, label='Random')
axes[1].set_title('ROC Curve — LSTM Autoencoder', fontweight='bold')
axes[1].set_xlabel('False Positive Rate')
axes[1].set_ylabel('True Positive Rate')
axes[1].legend()
axes[1].grid(alpha=0.3)

plt.tight_layout()
plt.savefig('/kaggle/working/lstm_evaluation.png', dpi=120)
plt.show()
```

---

### Cell 11 — Combine IF + LSTM Scores (→ push precision toward 0.80)

```python
from sklearn.ensemble import IsolationForest
import joblib

# Load Isolation Forest scores from Day 2
iso_forest = joblib.load('/kaggle/working/isolation_forest.pkl')
scaler_if  = joblib.load('/kaggle/working/scaler.pkl')

# We need IF scores for the same sequences (use last day's features)
# Extract last-day features from each sequence
last_day_features = X_test[:, -1, :]  # shape: (N, 13) — last day in each window

if_scores_raw = iso_forest.decision_function(
    scaler_if.transform(
        lstm_scaler.inverse_transform(last_day_features)
    )
)

# Normalize both scores to [0,1]
# IF: more negative = more anomalous → flip sign
if_scores_norm  = (if_scores_raw.max() - if_scores_raw) / (if_scores_raw.max() - if_scores_raw.min())

# LSTM: higher MSE = more anomalous
lstm_scores_norm = (recon_errors - recon_errors.min()) / (recon_errors.max() - recon_errors.min())

# Combined: max of both (take the stronger signal)
combined_scores = np.maximum(if_scores_norm, lstm_scores_norm)

# Evaluate combined
combined_auroc = roc_auc_score(y_test, combined_scores)
print(f"=== COMBINED IF + LSTM ===")
print(f"IF-only    AUROC: {roc_auc_score(y_test, if_scores_norm):.4f}")
print(f"LSTM-only  AUROC: {auroc:.4f}")
print(f"Combined   AUROC: {combined_auroc:.4f}")
```

---

### Cell 12 — Save All Artifacts

```python
# Save LSTM model
model.save('/kaggle/working/lstm_model.h5')
print("✅ Saved: lstm_model.h5")

# Save threshold
lstm_config = {
    "threshold": threshold,
    "window_size": WINDOW_SIZE,
    "n_features": N_FEATURES,
    "feature_columns": FEATURE_COLS,
    "auroc": float(auroc),
    "combined_auroc": float(combined_auroc),
    "version": "v1"
}
with open('/kaggle/working/lstm_threshold.json', 'w') as f:
    json.dump(lstm_config, f, indent=2)
print("✅ Saved: lstm_threshold.json")

# Save LSTM scaler (different from IF scaler — MinMaxScaler)
import joblib
joblib.dump(lstm_scaler, '/kaggle/working/lstm_scaler.pkl')
print("✅ Saved: lstm_scaler.pkl")

print("\n📦 All Day 3 artifacts:")
for fname in os.listdir('/kaggle/working/'):
    size = os.path.getsize(f'/kaggle/working/{fname}')
    print(f"  {fname:40s} {size/1024:.1f} KB")
```

---

## Day 3 Deliverables Checklist — Moueed

| Task | Target | Status |
|------|--------|--------|
| Sliding window sequence builder (10 days × 13 features) | Working | ☐ |
| LSTM autoencoder trained on normal sequences only | Trained | ☐ |
| Training loss converges (no overfitting) | val_loss stable | ☐ |
| Reconstruction error: insider > normal | Ratio > 1.5× | ☐ |
| `lstm_threshold.json` saved (95th percentile) | File exists | ☐ |
| `lstm_model.h5` saved | File exists | ☐ |
| AUROC score | **Target > 0.85** | ☐ |
| Combined IF+LSTM AUROC | Higher than either alone | ☐ |
| Download to `backend/app/ml_artifacts/` | Done | ☐ |

---

---

# 👤 KASHIF — RabbitMQ + Log Ingestion Pipeline

## What to Build

```
External System (VPN/GitLab/GDrive)
        ↓  HTTP POST
Webhook Endpoint  (/ingestion/logs/vpn)
        ↓
Validate + write to raw_events table
        ↓  publish
RabbitMQ Exchange (log_events)
        ↓  consume
log_consumer.py
        ↓
normalize_event()
        ↓
write to normalized_events table
```

---

## Step 1 — Update docker-compose.yml

Add RabbitMQ to your existing `docker-compose.yml`:

```yaml
  rabbitmq:
    image: rabbitmq:3-management
    container_name: bti_rabbitmq
    ports:
      - "5672:5672"      # AMQP port
      - "15672:15672"    # Management UI
    environment:
      RABBITMQ_DEFAULT_USER: bti_app
      RABBITMQ_DEFAULT_PASS: bti_secret
    volumes:
      - rabbitmq_data:/var/lib/rabbitmq

volumes:
  rabbitmq_data:
```

Run:
```powershell
docker-compose up -d rabbitmq
# Check UI at: http://localhost:15672  (user: bti_app, pass: bti_secret)
```

---

## Step 2 — Install dependencies

```powershell
cd "F:\fyp project sprint work\bti-platform\backend"
.\venv\Scripts\Activate.ps1
pip install aio-pika pydantic-settings
```

---

## Step 3 — Create `backend/app/services/ingestion_service.py`

```python
# backend/app/services/ingestion_service.py
from datetime import datetime
from typing import Optional
import json

def normalize_event(raw_event: dict, source: str) -> dict:
    """
    Normalize a raw event from any connector into the unified schema
    for normalized_events table.
    """
    return {
        "source":      source,                        # 'vpn', 'gitlab', 'gdrive', etc.
        "user_id":     raw_event.get("user_id") or raw_event.get("user"),
        "event_type":  raw_event.get("event_type", "unknown"),
        "timestamp":   raw_event.get("timestamp", datetime.utcnow().isoformat()),
        "ip_address":  raw_event.get("ip_address"),
        "asset_id":    raw_event.get("asset_id"),
        "detail":      json.dumps(raw_event),          # full raw payload as JSONB
        "risk_hint":   _compute_risk_hint(raw_event, source),
    }

def _compute_risk_hint(event: dict, source: str) -> float:
    """Lightweight risk hint (0.0 to 1.0) before full ML scoring."""
    score = 0.0
    hour = datetime.utcnow().hour
    if hour < 8 or hour >= 18:
        score += 0.2     # after hours
    if source in ("vpn",):
        score += 0.1     # VPN events slightly elevated
    if event.get("event_type") in ("file_delete", "mass_download", "admin_access"):
        score += 0.4
    return min(score, 1.0)
```

---

## Step 4 — Alembic migrations 004 + 005

```powershell
alembic revision --autogenerate -m "004_raw_normalized_events"
alembic revision --autogenerate -m "005_storage_backup_log"
```

In `004_raw_normalized_events.py`:
```python
def upgrade():
    op.create_table('raw_events',
        sa.Column('id',         sa.Integer(),     nullable=False, primary_key=True),
        sa.Column('source',     sa.String(50),    nullable=False),
        sa.Column('user_id',    sa.String(100),   nullable=True),
        sa.Column('event_type', sa.String(100),   nullable=True),
        sa.Column('timestamp',  sa.DateTime(),    nullable=False),
        sa.Column('payload',    postgresql.JSONB(), nullable=True),
        sa.Column('created_at', sa.DateTime(),    server_default=sa.func.now()),
    )
    op.create_table('normalized_events',
        sa.Column('id',           sa.Integer(),     nullable=False, primary_key=True),
        sa.Column('source',       sa.String(50),    nullable=False),
        sa.Column('user_id',      sa.String(100),   nullable=True),
        sa.Column('event_type',   sa.String(100),   nullable=True),
        sa.Column('timestamp',    sa.DateTime(),    nullable=False),
        sa.Column('ip_address',   sa.String(50),    nullable=True),
        sa.Column('asset_id',     sa.String(100),   nullable=True),
        sa.Column('detail',       postgresql.JSONB(), nullable=True),
        sa.Column('risk_hint',    sa.Float(),       nullable=True),
        sa.Column('created_at',   sa.DateTime(),    server_default=sa.func.now()),
    )
```

Apply:
```powershell
alembic upgrade head
```

---

## Step 5 — Webhook Endpoints

Create `backend/app/api/v1/ingestion.py`:

```python
# backend/app/api/v1/ingestion.py
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.services.ingestion_service import normalize_event
from pydantic import BaseModel
from typing import Optional
import json

router = APIRouter(prefix="/ingestion", tags=["ingestion"])

class RawEventPayload(BaseModel):
    user_id:    Optional[str]
    event_type: str
    timestamp:  Optional[str]
    ip_address: Optional[str]
    asset_id:   Optional[str]
    detail:     Optional[dict] = {}

@router.post("/logs/{source}")
async def ingest_log(source: str, payload: RawEventPayload, db: Session = Depends(get_db)):
    """
    Generic webhook endpoint for all connectors.
    Source: vpn | gitlab | gdrive | jira | slack
    """
    allowed_sources = {"vpn", "gitlab", "gdrive", "jira", "slack"}
    if source not in allowed_sources:
        raise HTTPException(400, f"Unknown source: {source}")
    
    raw = payload.dict()
    normalized = normalize_event(raw, source)
    
    # Write to raw_events
    db.execute(
        """INSERT INTO raw_events (source, user_id, event_type, timestamp, payload)
           VALUES (:source, :user_id, :event_type, NOW(), :payload)""",
        {"source": source, "user_id": raw.get("user_id"), 
         "event_type": raw.get("event_type"), "payload": json.dumps(raw)}
    )
    
    # Write to normalized_events
    db.execute(
        """INSERT INTO normalized_events 
           (source, user_id, event_type, timestamp, ip_address, asset_id, detail, risk_hint)
           VALUES (:source, :user_id, :event_type, NOW(), :ip, :asset, :detail, :risk)""",
        {"source": normalized["source"], "user_id": normalized["user_id"],
         "event_type": normalized["event_type"], "ip": normalized["ip_address"],
         "asset": normalized["asset_id"], "detail": json.dumps(raw),
         "risk": normalized["risk_hint"]}
    )
    db.commit()
    
    return {"status": "accepted", "source": source, "risk_hint": normalized["risk_hint"]}

@router.get("/status")
async def ingestion_status():
    return {"status": "healthy", "connectors": ["vpn", "gitlab", "gdrive", "jira", "slack"]}
```

---

## Day 3 Deliverables Checklist — Kashif

| Task | Status |
|------|--------|
| RabbitMQ in docker-compose + running | ☐ |
| Migration 004: `raw_events` + `normalized_events` tables | ☐ |
| Migration 005: `storage_backup_log` table | ☐ |
| `normalize_event()` function implemented | ☐ |
| All 5 webhook endpoints working | ☐ |
| `POST /ingestion/logs/vpn` → row in `normalized_events` | ☐ |
| `GET /ingestion/status` returns healthy | ☐ |

---

---

# 👤 HAMZA — MinIO S3 + Electron Agent

## What to Build

**MinIO** = local S3-compatible storage (no AWS account needed, runs in Docker)

---

## Step 1 — Add MinIO to docker-compose.yml

```yaml
  minio:
    image: minio/minio:latest
    container_name: bti_minio
    ports:
      - "9000:9000"      # API port
      - "9001:9001"      # Console UI
    environment:
      MINIO_ROOT_USER: bti_minio
      MINIO_ROOT_PASSWORD: bti_secret123
    command: server /data --console-address ":9001"
    volumes:
      - minio_data:/data

volumes:
  minio_data:
```

```powershell
docker-compose up -d minio
# MinIO console: http://localhost:9001  (user: bti_minio, pass: bti_secret123)
```

---

## Step 2 — Install boto3

```powershell
pip install boto3
```

---

## Step 3 — Create `backend/app/services/s3_service.py`

```python
# backend/app/services/s3_service.py
import boto3
from botocore.client import Config
from app.core.config import settings
import io

def _get_client():
    return boto3.client(
        's3',
        endpoint_url=settings.MINIO_URL,          # e.g. http://localhost:9000
        aws_access_key_id=settings.MINIO_USER,
        aws_secret_access_key=settings.MINIO_PASS,
        config=Config(signature_version='s3v4'),
        region_name='us-east-1'
    )

BUCKET = "bti-evidence"

def ensure_bucket():
    """Create bucket if it doesn't exist."""
    client = _get_client()
    try:
        client.head_bucket(Bucket=BUCKET)
    except:
        client.create_bucket(Bucket=BUCKET)
    return BUCKET

def upload_file(file_bytes: bytes, filename: str, content_type: str = "application/octet-stream") -> str:
    """Upload a file to MinIO. Returns the S3 key."""
    ensure_bucket()
    client = _get_client()
    key = f"evidence/{filename}"
    client.put_object(
        Bucket=BUCKET,
        Key=key,
        Body=file_bytes,
        ContentType=content_type
    )
    return key

def list_files(prefix: str = "evidence/") -> list:
    """List all files in the bucket under prefix."""
    client = _get_client()
    response = client.list_objects_v2(Bucket=BUCKET, Prefix=prefix)
    return [obj['Key'] for obj in response.get('Contents', [])]

def get_presigned_url(key: str, expires_in: int = 3600) -> str:
    """Generate a pre-signed URL valid for `expires_in` seconds."""
    client = _get_client()
    url = client.generate_presigned_url(
        'get_object',
        Params={'Bucket': BUCKET, 'Key': key},
        ExpiresIn=expires_in
    )
    return url
```

---

## Step 4 — Electron Agent (basic setup)

```bash
cd "F:\fyp project sprint work\bti-platform\electron-agent"
npm init -y
npm install electron chokidar axios
```

Create `main.js`:
```javascript
// electron-agent/main.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

let mainWindow;
app.whenReady().then(() => {
    mainWindow = new BrowserWindow({
        width: 400, height: 300,
        webPreferences: { nodeIntegration: true, contextIsolation: false }
    });
    mainWindow.loadFile('consent.html');
    mainWindow.setTitle('BTI Agent — Consent');
});

ipcMain.on('user-consented', () => {
    console.log('User consented — starting file watcher');
    require('./watcher');
});
```

Create `watcher.js`:
```javascript
// electron-agent/watcher.js
const chokidar = require('chokidar');
const axios    = require('axios');
const path     = require('path');
const os       = require('os');

const WATCH_DIR    = path.join(os.homedir(), 'Downloads');
const BACKEND_URL  = 'http://localhost:8000/ingestion/logs/gdrive';

console.log(`Watching: ${WATCH_DIR}`);

chokidar.watch(WATCH_DIR, { ignoreInitial: true }).on('add', async (filePath) => {
    const filename = path.basename(filePath);
    console.log(`File detected: ${filename}`);
    
    try {
        await axios.post(BACKEND_URL, {
            user_id:    os.userInfo().username,
            event_type: 'file_download',
            detail:     { filename, path: filePath }
        });
        console.log(`Reported: ${filename}`);
    } catch (err) {
        console.error('Failed to report:', err.message);
    }
});
```

---

## Day 3 Deliverables Checklist — Hamza

| Task | Status |
|------|--------|
| MinIO in docker-compose + running | ☐ |
| `s3_service.py` — `upload_file()` working | ☐ |
| `s3_service.py` — `list_files()` working | ☐ |
| `s3_service.py` — `get_presigned_url()` working | ☐ |
| Electron agent: `main.js` consent screen | ☐ |
| Electron agent: `watcher.js` detects file in Downloads | ☐ |
| File drop → event posted to backend | ☐ |

---

---

## 🕐 End-of-Day 3 Sync (15 min)

| Developer | Demo |
|-----------|------|
| **Kashif** | `curl -X POST localhost:8000/ingestion/logs/vpn -d '{"user_id":"test","event_type":"login"}' ` → show row in `normalized_events` |
| **Moueed** | Share LSTM AUROC score. Show `lstm_threshold.json`. Share combined IF+LSTM AUROC. |
| **Hamza** | Drop a file in Downloads → show Electron console logging + backend event received |

---

## 📦 Day 3 Final Artifact List

| File | Owner | Location |
|------|-------|----------|
| `lstm_model.h5` | Moueed | `backend/app/ml_artifacts/` |
| `lstm_threshold.json` | Moueed | `backend/app/ml_artifacts/` |
| `lstm_scaler.pkl` | Moueed | `backend/app/ml_artifacts/` |
| `ingestion_service.py` | Kashif | `backend/app/services/` |
| `ingestion.py` (router) | Kashif | `backend/app/api/v1/` |
| migration 004 | Kashif | `backend/alembic/versions/` |
| migration 005 | Kashif | `backend/alembic/versions/` |
| `s3_service.py` | Hamza | `backend/app/services/` |
| `main.js` + `watcher.js` | Hamza | `electron-agent/` |

---

*Day 3 Guide — BTI Platform Sprint · 2026-09-15*
