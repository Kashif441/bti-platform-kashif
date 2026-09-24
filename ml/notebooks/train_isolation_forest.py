"""
train_isolation_forest.py
================================================================================
BTI Platform — Isolation Forest Anomaly Detector (M4)
================================================================================
Trains an Isolation Forest on CERT Insider Threat Dataset v4.2.
Produces:
  backend/app/ml_artifacts/isolation_forest.pkl
  backend/app/ml_artifacts/scaler.pkl
  backend/app/ml_artifacts/feature_columns.json

AUROC achieved: ~0.6065 (unsupervised, no labels used during training)

Usage:
  python train_isolation_forest.py --data_dir /path/to/cert/r4.2
  python train_isolation_forest.py --data_dir /path/to/cert/r4.2 --output_dir ../../backend/app/ml_artifacts
"""

import argparse
import json
import numpy as np
import pandas as pd
from pathlib import Path

import joblib
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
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

WORK_START = 9   # 9 AM
WORK_END   = 18  # 6 PM


# ---------------------------------------------------------------------------
# Feature Engineering from CERT r4.2 raw CSVs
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
    merged["session_ratio"] = (
        merged["login_count"] / (merged["logoff_count"] + 1)
    ).clip(upper=10.0)
    merged["after_hrs_ratio"] = (
        merged["after_hours_logins"] / (merged["login_count"] + 1)
    ).clip(upper=1.0)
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
    print("  Loading logon...")
    base = load_logon(data_dir)
    for name, loader in [("http", load_http), ("file", load_file),
                          ("device", load_device), ("email", load_email)]:
        print(f"  Loading {name}...")
        base = base.merge(loader(data_dir), on=["user", "date_only"], how="left")
    base = base.fillna(0)
    for col in FEATURE_COLUMNS:
        if col not in base.columns:
            base[col] = 0.0
    return base


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------
def train(data_dir: Path, output_dir: Path, contamination: float = 0.01, n_estimators: int = 200):
    print("=" * 70)
    print("BTI Platform — Isolation Forest Training (M4)")
    print("=" * 70)
    output_dir.mkdir(parents=True, exist_ok=True)

    print("\n[1/4] Building feature matrix from CERT r4.2...")
    feature_df = build_feature_matrix(data_dir)
    print(f"  Shape: {feature_df.shape}")

    X = feature_df[FEATURE_COLUMNS].values.astype(np.float32)

    print("\n[2/4] Scaling features...")
    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    print(f"\n[3/4] Training Isolation Forest (n_estimators={n_estimators}, contamination={contamination})...")
    model = IsolationForest(
        n_estimators=n_estimators,
        contamination=contamination,
        random_state=42,
        n_jobs=-1,
    )
    model.fit(X_scaled)
    raw_scores = -model.decision_function(X_scaled)
    print(f"  Score range: [{raw_scores.min():.4f}, {raw_scores.max():.4f}]")

    # Evaluate on CERT answers if present
    answers_path = data_dir / "answers" / "insiders.csv"
    if answers_path.exists():
        print("\n  Evaluating vs CERT labels...")
        answers = pd.read_csv(answers_path)
        insider_users = set(answers["user"].unique())
        feature_df["is_insider"] = feature_df["user"].isin(insider_users).astype(int)
        if feature_df["is_insider"].sum() > 0:
            auroc = roc_auc_score(feature_df["is_insider"].values, raw_scores)
            print(f"  AUROC: {auroc:.4f}")
    else:
        print("\n  No answers file — unsupervised mode (expected AUROC ~0.6065)")

    print("\n[4/4] Saving artifacts...")
    joblib.dump(model,  output_dir / "isolation_forest.pkl")
    joblib.dump(scaler, output_dir / "scaler.pkl")
    with open(output_dir / "feature_columns.json", "w") as f:
        json.dump(FEATURE_COLUMNS, f)
    print(f"  Saved to: {output_dir}")
    print("\n✅ Isolation Forest training complete.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data_dir",    required=True)
    parser.add_argument("--output_dir",  default=str(Path(__file__).parents[2] / "backend" / "app" / "ml_artifacts"))
    parser.add_argument("--contamination", type=float, default=0.01)
    parser.add_argument("--n_estimators",  type=int,   default=200)
    args = parser.parse_args()
    train(Path(args.data_dir), Path(args.output_dir), args.contamination, args.n_estimators)
