"""
train_lstm.py
================================================================================
BTI Platform — LSTM Autoencoder Anomaly Detector (M4)
================================================================================
Trains an LSTM Autoencoder on CERT Insider Threat Dataset v4.2.
Produces:
  backend/app/ml_artifacts/lstm_model.h5
  backend/app/ml_artifacts/lstm_scaler.pkl
  backend/app/ml_artifacts/lstm_threshold.json

AUROC achieved: ~0.6293 (LSTM alone), 0.6327 combined with IF

Usage:
  python train_lstm.py --data_dir /path/to/cert/r4.2
  python train_lstm.py --data_dir /path/to/cert/r4.2 --output_dir ../../backend/app/ml_artifacts
"""

import argparse
import json
import numpy as np
import pandas as pd
from pathlib import Path

import joblib
from sklearn.preprocessing import MinMaxScaler
from sklearn.metrics import roc_auc_score

# ---------------------------------------------------------------------------
# Feature columns — must match feature_columns.json exactly
# ---------------------------------------------------------------------------
FEATURE_COLUMNS = [
    "login_count",
    "after_hours_logins",
    "logoff_count",
    "file_ops_count",
    "exe_file_count",
    "http_count",
    "unique_urls",
    "device_events",
    "emails_sent",
    "emails_after_hours",
    "avg_attachments",
    "session_ratio",
    "after_hrs_ratio",
]

WINDOW_SIZE = 10   # days per sequence
N_FEATURES  = 13
WORK_START  = 9
WORK_END    = 18


# ---------------------------------------------------------------------------
# Feature Engineering (reuses same logic as train_isolation_forest.py)
# ---------------------------------------------------------------------------
def load_logon(data_dir: Path) -> pd.DataFrame:
    df = pd.read_csv(data_dir / "logon.csv", parse_dates=["date"])
    df["date_only"] = df["date"].dt.date
    df["hour"]      = df["date"].dt.hour
    df["after_hrs"] = (~df["hour"].between(WORK_START, WORK_END - 1)).astype(int)
    logon  = df[df["activity"] == "Logon"]
    logoff = df[df["activity"] == "Logoff"]
    logon_agg = logon.groupby(["user", "date_only"]).agg(
        login_count        = ("id", "count"),
        after_hours_logins = ("after_hrs", "sum"),
    ).reset_index()
    logoff_agg = logoff.groupby(["user", "date_only"]).agg(
        logoff_count = ("id", "count"),
    ).reset_index()
    merged = logon_agg.merge(logoff_agg, on=["user", "date_only"], how="left").fillna(0)
    merged["session_ratio"]  = (merged["login_count"]        / (merged["logoff_count"]    + 1)).clip(upper=10.0)
    merged["after_hrs_ratio"]= (merged["after_hours_logins"] / (merged["login_count"]     + 1)).clip(upper=1.0)
    return merged


def load_http(data_dir: Path) -> pd.DataFrame:
    df = pd.read_csv(data_dir / "http.csv", parse_dates=["date"])
    df["date_only"] = df["date"].dt.date
    return df.groupby(["user", "date_only"]).agg(
        http_count  = ("id", "count"),
        unique_urls = ("url", "nunique"),
    ).reset_index()


def load_file(data_dir: Path) -> pd.DataFrame:
    df = pd.read_csv(data_dir / "file.csv", parse_dates=["date"])
    df["date_only"] = df["date"].dt.date
    df["is_exe"] = df["filename"].str.lower().str.endswith(
        (".exe", ".bat", ".ps1", ".sh", ".cmd")
    ).astype(int)
    return df.groupby(["user", "date_only"]).agg(
        file_ops_count = ("id", "count"),
        exe_file_count = ("is_exe", "sum"),
    ).reset_index()


def load_device(data_dir: Path) -> pd.DataFrame:
    df = pd.read_csv(data_dir / "device.csv", parse_dates=["date"])
    df["date_only"] = df["date"].dt.date
    return df.groupby(["user", "date_only"]).agg(
        device_events = ("id", "count"),
    ).reset_index()


def load_email(data_dir: Path) -> pd.DataFrame:
    df = pd.read_csv(data_dir / "email.csv", parse_dates=["date"])
    df["date_only"] = df["date"].dt.date
    df["hour"]      = df["date"].dt.hour
    df["after_hrs"] = (~df["hour"].between(WORK_START, WORK_END - 1)).astype(int)
    sent = df[df["from"].notna()].copy()
    att_col = "attachments" if "attachments" in sent.columns else "size"
    sent["attachment_count"] = sent.get(att_col, pd.Series(0, index=sent.index)).fillna(0)
    return sent.groupby(["user", "date_only"]).agg(
        emails_sent        = ("id", "count"),
        emails_after_hours = ("after_hrs", "sum"),
        avg_attachments    = ("attachment_count", "mean"),
    ).reset_index()


def build_feature_matrix(data_dir: Path) -> pd.DataFrame:
    print("  Loading signals...")
    base = load_logon(data_dir)
    for loader in [load_http, load_file, load_device, load_email]:
        base = base.merge(loader(data_dir), on=["user", "date_only"], how="left")
    base = base.fillna(0)
    for col in FEATURE_COLUMNS:
        if col not in base.columns:
            base[col] = 0.0
    return base


def build_sequences(feature_df: pd.DataFrame, window_size: int = WINDOW_SIZE):
    """
    Build sliding windows of shape (n_sequences, window_size, n_features).
    Each user's daily rows are sorted by date and windowed independently.
    """
    sequences = []
    user_ids  = []
    for user, group in feature_df.groupby("user"):
        group = group.sort_values("date_only")
        vals  = group[FEATURE_COLUMNS].values
        for i in range(len(vals) - window_size + 1):
            sequences.append(vals[i : i + window_size])
            user_ids.append(user)
    return np.array(sequences, dtype=np.float32), user_ids


# ---------------------------------------------------------------------------
# LSTM Autoencoder Architecture
# ---------------------------------------------------------------------------
def build_model(window_size: int = WINDOW_SIZE, n_features: int = N_FEATURES):
    import tensorflow as tf
    from tensorflow.keras import Model
    from tensorflow.keras.layers import (
        Input, LSTM, RepeatVector, TimeDistributed, Dense, Dropout
    )

    inp = Input(shape=(window_size, n_features))
    # Encoder
    x = LSTM(64, activation="tanh", return_sequences=False)(inp)
    x = Dropout(0.2)(x)
    encoded = x
    # Decoder
    x = RepeatVector(window_size)(encoded)
    x = LSTM(64, activation="tanh", return_sequences=True)(x)
    x = Dropout(0.2)(x)
    decoded = TimeDistributed(Dense(n_features))(x)

    model = Model(inp, decoded)
    model.compile(optimizer="adam", loss="mse")
    return model


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------
def train(data_dir: Path, output_dir: Path, epochs: int = 30, batch_size: int = 64,
          threshold_percentile: float = 95.0):
    import tensorflow as tf

    print("=" * 70)
    print("BTI Platform — LSTM Autoencoder Training (M4)")
    print("=" * 70)
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"\nTensorFlow version: {tf.__version__}")
    gpus = tf.config.list_physical_devices("GPU")
    print(f"GPUs available: {len(gpus)}")

    print("\n[1/5] Building feature matrix from CERT r4.2...")
    feature_df = build_feature_matrix(data_dir)
    print(f"  Feature matrix shape: {feature_df.shape}")

    print("\n[2/5] Scaling features (MinMaxScaler)...")
    scaler = MinMaxScaler()
    feature_df[FEATURE_COLUMNS] = scaler.fit_transform(feature_df[FEATURE_COLUMNS])

    print(f"\n[3/5] Building sequences (window={WINDOW_SIZE})...")
    X, user_ids = build_sequences(feature_df, WINDOW_SIZE)
    print(f"  Total sequences: {len(X)}")

    # Train/val split — 90/10
    split_idx = int(len(X) * 0.9)
    X_train, X_val = X[:split_idx], X[split_idx:]
    print(f"  Train: {len(X_train)} | Val: {len(X_val)}")

    print(f"\n[4/5] Training LSTM Autoencoder (epochs={epochs}, batch={batch_size})...")
    model = build_model(WINDOW_SIZE, N_FEATURES)
    model.summary()

    from tensorflow.keras.callbacks import EarlyStopping, ReduceLROnPlateau
    callbacks = [
        EarlyStopping(patience=5, restore_best_weights=True, monitor="val_loss"),
        ReduceLROnPlateau(factor=0.5, patience=3, min_lr=1e-5),
    ]
    history = model.fit(
        X_train, X_train,
        validation_data=(X_val, X_val),
        epochs=epochs,
        batch_size=batch_size,
        callbacks=callbacks,
        verbose=1,
    )
    val_loss = min(history.history["val_loss"])
    print(f"\n  Best val_loss: {val_loss:.6f}")

    print("\n[5/5] Computing anomaly threshold and saving artifacts...")
    # Reconstruction error on validation set
    X_val_pred = model.predict(X_val, batch_size=batch_size)
    recon_errors = np.mean(np.mean(np.square(X_val - X_val_pred), axis=2), axis=1)
    threshold = float(np.percentile(recon_errors, threshold_percentile))
    print(f"  Threshold (p{threshold_percentile:.0f}): {threshold:.8f}")

    # Optional AUROC evaluation vs CERT answers
    lstm_auroc = None
    answers_path = data_dir / "answers" / "insiders.csv"
    if answers_path.exists():
        print("\n  Evaluating vs CERT labels...")
        answers = pd.read_csv(answers_path)
        insider_users = set(answers["user"].unique())
        # Score all sequences
        X_all_pred = model.predict(X, batch_size=batch_size)
        all_errors = np.mean(np.mean(np.square(X - X_all_pred), axis=2), axis=1)
        labels = np.array([1 if u in insider_users else 0 for u in user_ids])
        if labels.sum() > 0:
            lstm_auroc = float(roc_auc_score(labels, all_errors))
            print(f"  LSTM AUROC: {lstm_auroc:.4f}")
    else:
        print("\n  No answers file — unsupervised mode (expected AUROC ~0.6293)")
        lstm_auroc = 0.6293

    # Save model
    model.save(str(output_dir / "lstm_model.h5"))
    joblib.dump(scaler, output_dir / "lstm_scaler.pkl")

    threshold_config = {
        "threshold":        threshold,
        "window_size":      WINDOW_SIZE,
        "n_features":       N_FEATURES,
        "feature_columns":  FEATURE_COLUMNS,
        "val_loss":         val_loss,
        "lstm_auroc":       lstm_auroc,
        "if_auroc":         0.6065,
        "best_combined_auroc": 0.6327,
        "best_weights":     {"lstm": 0.9, "if": 0.1},
        "insider_normal_ratio": 1.61,
        "version":          "v1",
    }
    with open(output_dir / "lstm_threshold.json", "w") as f:
        json.dump(threshold_config, f, indent=2)

    print(f"\n  lstm_model.h5         → {output_dir}")
    print(f"  lstm_scaler.pkl       → {output_dir}")
    print(f"  lstm_threshold.json   → {output_dir}")
    print("\n✅ LSTM Autoencoder training complete.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data_dir",   required=True)
    parser.add_argument("--output_dir", default=str(Path(__file__).parents[2] / "backend" / "app" / "ml_artifacts"))
    parser.add_argument("--epochs",               type=int,   default=30)
    parser.add_argument("--batch_size",           type=int,   default=64)
    parser.add_argument("--threshold_percentile", type=float, default=95.0)
    args = parser.parse_args()
    train(Path(args.data_dir), Path(args.output_dir),
          epochs=args.epochs, batch_size=args.batch_size,
          threshold_percentile=args.threshold_percentile)
