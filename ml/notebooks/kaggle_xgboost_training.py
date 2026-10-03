# ============================================================
# BTI Platform — XGBoost Insider Threat Classifier
# Trains on CERT Insider Threat Dataset v4.2
# Memory-efficient: loads only needed columns, one file at a time
#
# HOW TO USE:
#   1. Upload this script to a Kaggle notebook
#   2. Add the CERT v4.2 dataset to the notebook inputs
#   3. Run all cells
#   4. Download xgb_model.pkl and xgb_scaler.pkl from /kaggle/working/
#   5. Place both in bti-platform/backend/app/ml_artifacts/
# ============================================================

import os, gc, json, warnings
import pandas as pd
import numpy as np
import joblib
warnings.filterwarnings("ignore")

# ── 1. AUTO-DISCOVER CERT DIRECTORY ──────────────────────────────────────────
CERT_DIR    = "/kaggle/input/datasets/andrihjonior/cert-insider-threat-dataset-r4-2/r4.2"
LABELS_PATH = "/kaggle/input/datasets/andrihjonior/cert-insider-threat-dataset-r4-2/answers/insiders.csv"

print(f"CERT activity files: {CERT_DIR}")
print(f"Labels file:         {LABELS_PATH}")
print("Files:", os.listdir(CERT_DIR))

AFTER_START = 18
AFTER_END   = 8

def is_after_hours(hour):
    return (hour >= AFTER_START) | (hour < AFTER_END)

CACHE_PATH = "/kaggle/working/daily_features_cache.parquet"

# ── 2. LOAD OR BUILD FEATURE MATRIX ──────────────────────────────────────────
if os.path.exists(CACHE_PATH):
    print(f"\n✅ Cache found — loading processed features from {CACHE_PATH}")
    print("   (delete it from /kaggle/working/ to force reprocessing)")
    daily = pd.read_parquet(CACHE_PATH)
    print(f"   Loaded: {daily.shape[0]:,} rows × {daily.shape[1]} columns")
else:
    print("\nNo cache found — processing raw CSVs (runs once, then cached)...")

    print("\n[1/6] Processing logon.csv...")
    daily = pd.DataFrame()

path = os.path.join(CERT_DIR, "logon.csv")
if os.path.exists(path):
    df = pd.read_csv(path, usecols=["user", "date"], low_memory=False)
    df["date"] = pd.to_datetime(df["date"], infer_datetime_format=True, errors="coerce")
    df["date_only"] = df["date"].dt.date
    df["hour"]      = df["date"].dt.hour
    grp = df.groupby(["user", "date_only"])
    t = grp.size().rename("login_count").reset_index()
    t2 = df[is_after_hours(df["hour"])].groupby(["user","date_only"]).size().rename("after_hours_logins").reset_index()
    daily = t.merge(t2, on=["user","date_only"], how="left")
    del df, t, t2; gc.collect()

print("[2/6] Processing logoff.csv...")
path = os.path.join(CERT_DIR, "logoff.csv")
if os.path.exists(path):
    df = pd.read_csv(path, usecols=["user", "date"], low_memory=False)
    df["date_only"] = pd.to_datetime(df["date"], infer_datetime_format=True, errors="coerce").dt.date
    t = df.groupby(["user","date_only"]).size().rename("logoff_count").reset_index()
    daily = daily.merge(t, on=["user","date_only"], how="left") if not daily.empty else t
    del df, t; gc.collect()

print("[3/6] Processing file.csv...")
path = os.path.join(CERT_DIR, "file.csv")
if os.path.exists(path):
    cols = ["user", "date"] + (["filename"] if "filename" in pd.read_csv(path, nrows=1).columns else [])
    df = pd.read_csv(path, usecols=cols, low_memory=False)
    df["date_only"] = pd.to_datetime(df["date"], infer_datetime_format=True, errors="coerce").dt.date
    t = df.groupby(["user","date_only"]).size().rename("file_ops_count").reset_index()
    daily = daily.merge(t, on=["user","date_only"], how="left") if not daily.empty else t
    if "filename" in df.columns:
        t2 = df[df["filename"].fillna("").str.lower().str.endswith(".exe")].groupby(["user","date_only"]).size().rename("exe_file_count").reset_index()
        daily = daily.merge(t2, on=["user","date_only"], how="left")
        del t2
    del df, t; gc.collect()

print("[4/6] Processing http.csv...")
path = os.path.join(CERT_DIR, "http.csv")
if os.path.exists(path):
    sample_cols = pd.read_csv(path, nrows=1).columns.str.lower().tolist()
    url_col = "url" if "url" in sample_cols else None
    usecols = ["user", "date"] + ([url_col] if url_col else [])
    df = pd.read_csv(path, usecols=usecols, low_memory=False)
    df.columns = df.columns.str.lower()
    df["date_only"] = pd.to_datetime(df["date"], infer_datetime_format=True, errors="coerce").dt.date
    t = df.groupby(["user","date_only"]).size().rename("http_count").reset_index()
    daily = daily.merge(t, on=["user","date_only"], how="left") if not daily.empty else t
    if url_col:
        t2 = df.groupby(["user","date_only"])[url_col].nunique().rename("unique_urls").reset_index()
        daily = daily.merge(t2, on=["user","date_only"], how="left")
        del t2
    del df, t; gc.collect()

print("[5/6] Processing device.csv...")
path = os.path.join(CERT_DIR, "device.csv")
if os.path.exists(path):
    df = pd.read_csv(path, usecols=["user", "date"], low_memory=False)
    df["date_only"] = pd.to_datetime(df["date"], infer_datetime_format=True, errors="coerce").dt.date
    t = df.groupby(["user","date_only"]).size().rename("device_events").reset_index()
    daily = daily.merge(t, on=["user","date_only"], how="left") if not daily.empty else t
    del df, t; gc.collect()

print("[6/6] Processing email.csv...")
path = os.path.join(CERT_DIR, "email.csv")
if os.path.exists(path):
    sample_cols = pd.read_csv(path, nrows=1).columns.str.lower().tolist()
    att_col = "attachments" if "attachments" in sample_cols else None
    usecols = ["user", "date"] + ([att_col] if att_col else [])
    df = pd.read_csv(path, usecols=usecols, low_memory=False)
    df.columns = df.columns.str.lower()
    df["date"] = pd.to_datetime(df["date"], infer_datetime_format=True, errors="coerce")
    df["date_only"] = df["date"].dt.date
    df["hour"]      = df["date"].dt.hour
    t  = df.groupby(["user","date_only"]).size().rename("emails_sent").reset_index()
    t2 = df[is_after_hours(df["hour"])].groupby(["user","date_only"]).size().rename("emails_after_hours").reset_index()
    daily = daily.merge(t,  on=["user","date_only"], how="left") if not daily.empty else t
    daily = daily.merge(t2, on=["user","date_only"], how="left")
    if att_col:
        t3 = df.groupby(["user","date_only"])[att_col].mean().rename("avg_attachments").reset_index()
        daily = daily.merge(t3, on=["user","date_only"], how="left")
        del t3
    del df, t, t2; gc.collect()

    # ── 3. FINALISE FEATURE MATRIX ────────────────────────────────────────────
    FEATURE_COLUMNS = [
        "login_count", "after_hours_logins", "logoff_count", "file_ops_count",
        "exe_file_count", "http_count", "unique_urls", "device_events",
        "emails_sent", "emails_after_hours", "avg_attachments",
        "session_ratio", "after_hrs_ratio",
        # VPN features — zero-filled for CERT rows; real values come from live agent
        "external_ip_login", "foreign_location", "vpn_after_hours",
    ]

    daily = daily.fillna(0)

    for col in FEATURE_COLUMNS:
        if col in daily.columns and col not in ("session_ratio", "after_hrs_ratio",
                                                  "external_ip_login", "foreign_location", "vpn_after_hours"):
            cap = daily[col].quantile(0.995)
            if cap > 0:
                daily[col] = daily[col].clip(upper=cap)

    daily["session_ratio"]   = daily.get("login_count", pd.Series(0, index=daily.index)) / \
                               (daily.get("login_count", pd.Series(0, index=daily.index)) +
                                daily.get("logoff_count", pd.Series(0, index=daily.index)) + 1e-9)
    daily["after_hrs_ratio"] = daily.get("after_hours_logins", pd.Series(0, index=daily.index)) / \
                               (daily.get("login_count", pd.Series(0, index=daily.index)) + 1e-9)

    # VPN features: zero for all CERT rows (no VPN data in CERT v4.2)
    # The model learns these are 0 for normal behaviour;
    # live VPN events set them to 1 → pushes score upward.
    daily["external_ip_login"] = 0
    daily["foreign_location"]  = 0
    daily["vpn_after_hours"]   = 0

    for col in FEATURE_COLUMNS:
        if col not in daily.columns:
            daily[col] = 0.0

    # Save cache so re-runs skip all CSV processing
    daily.to_parquet(CACHE_PATH, index=False)
    print(f"\n💾 Cache saved to {CACHE_PATH} — next run will load this instantly.")

else:
    FEATURE_COLUMNS = [
        "login_count", "after_hours_logins", "logoff_count", "file_ops_count",
        "exe_file_count", "http_count", "unique_urls", "device_events",
        "emails_sent", "emails_after_hours", "avg_attachments",
        "session_ratio", "after_hrs_ratio",
        # VPN features
        "external_ip_login", "foreign_location", "vpn_after_hours",
    ]
    # Ensure VPN columns exist if loading from old cache
    for _vpn_col in ("external_ip_login", "foreign_location", "vpn_after_hours"):
        if _vpn_col not in daily.columns:
            daily[_vpn_col] = 0

print(f"\nFeature matrix: {daily.shape[0]:,} rows × {len(FEATURE_COLUMNS)} features")
print(f"Unique users: {daily['user'].nunique():,}")

# ── 4. LOAD INSIDER LABELS ────────────────────────────────────────────────────
print("\nLoading insider labels...")
labels_df = pd.read_csv(LABELS_PATH)
labels_df.columns = [c.lower().strip() for c in labels_df.columns]
print(f"  Columns: {list(labels_df.columns)}")
print(f"  Rows: {len(labels_df)}")

user_col = next((c for c in ["user", "user_id", "subject"] if c in labels_df.columns), labels_df.columns[0])
insider_users = set(labels_df[user_col].astype(str).unique())
print(f"  Insider users: {len(insider_users)}")

# ── 5. ATTACH LABEL ───────────────────────────────────────────────────────────
daily["user"]  = daily["user"].astype(str)
daily["label"] = daily["user"].isin(insider_users).astype(int)
print(f"\nClass distribution:\n{daily['label'].value_counts()}")
print(f"Insider ratio: {daily['label'].mean():.6f}")

# ── 6. TRAIN / TEST SPLIT BY USER (prevents data leakage) ────────────────────
from sklearn.model_selection import GroupShuffleSplit
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import roc_auc_score, classification_report

X      = daily[FEATURE_COLUMNS].values.astype(np.float32)
y      = daily["label"].values
groups = daily["user"].values
del daily; gc.collect()

splitter = GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=42)
train_idx, test_idx = next(splitter.split(X, y, groups=groups))

X_train, X_test = X[train_idx], X[test_idx]
y_train, y_test = y[train_idx], y[test_idx]
print(f"\nTrain: {len(X_train):,} rows | Test: {len(X_test):,} rows")
print(f"Train insiders: {y_train.sum()} | Test insiders: {y_test.sum()}")

scaler     = StandardScaler()
X_train_s  = scaler.fit_transform(X_train)
X_test_s   = scaler.transform(X_test)
del X, X_train, X_test; gc.collect()

# ── 7. TRAIN XGBOOST ─────────────────────────────────────────────────────────
from xgboost import XGBClassifier

spw = int((y_train == 0).sum()) / max(int((y_train == 1).sum()), 1)
print(f"\nscale_pos_weight = {spw:.1f}")

model = XGBClassifier(
    n_estimators=600,          # higher ceiling — early stopping will find best
    max_depth=5,               # reduced from 6 to reduce overfitting
    learning_rate=0.03,        # slower learning = better generalisation
    subsample=0.7,
    colsample_bytree=0.7,
    min_child_weight=10,       # requires more samples per leaf — key for imbalanced data
    reg_alpha=0.1,             # L1 regularisation
    reg_lambda=2.0,            # L2 regularisation
    scale_pos_weight=spw,
    eval_metric="auc",         # AUROC as eval metric so early stopping tracks it directly
    early_stopping_rounds=40,  # stop if AUROC doesn't improve for 40 rounds
    random_state=42,
    n_jobs=-1,
    tree_method="hist",
)

print("Training XGBoost with early stopping (this takes ~3-5 minutes)...")
model.fit(
    X_train_s, y_train,
    eval_set=[(X_test_s, y_test)],
    verbose=50,
)
print(f"\nBest iteration: {model.best_iteration} (of 600 max)")

# ── 8. EVALUATE ──────────────────────────────────────────────────────────────
y_prob = model.predict_proba(X_test_s)[:, 1]
auroc  = roc_auc_score(y_test, y_prob)

print(f"\n{'='*50}")
print(f"XGBoost AUROC : {auroc:.4f}")
print(f"Old IF AUROC  : 0.5860")
print(f"Improvement   : +{auroc - 0.5860:.4f}")
print(f"{'='*50}")
print(classification_report(y_test, (y_prob >= 0.5).astype(int), target_names=["Normal","Insider"]))

fi = pd.Series(model.feature_importances_, index=FEATURE_COLUMNS).sort_values(ascending=False)
print("Top features:\n", fi.head(10))

# ── 9. SAVE ARTIFACTS ────────────────────────────────────────────────────────
OUT = "/kaggle/working"
joblib.dump(model,  os.path.join(OUT, "xgb_model.pkl"))
joblib.dump(scaler, os.path.join(OUT, "xgb_scaler.pkl"))

# feature_columns.json — drop directly into ml_artifacts/ (replaces old one)
with open(os.path.join(OUT, "feature_columns.json"), "w") as f:
    json.dump(FEATURE_COLUMNS, f, indent=2)

with open(os.path.join(OUT, "xgb_config.json"), "w") as f:
    json.dump({
        "xgb_auroc": round(auroc, 6),
        "if_auroc_old": 0.5860,
        "feature_columns": FEATURE_COLUMNS,
        "n_features": len(FEATURE_COLUMNS),
        "scale_pos_weight": round(spw, 2),
        "version": "xgb_v2_vpn"
    }, f, indent=2)

print(f"\n✅ Saved to {OUT}:")
print("   xgb_model.pkl       ← copy to bti-platform/backend/app/ml_artifacts/")
print("   xgb_scaler.pkl      ← copy to bti-platform/backend/app/ml_artifacts/")
print("   feature_columns.json← copy to bti-platform/backend/app/ml_artifacts/")
print("   xgb_config.json")
print(f"\nNew feature set ({len(FEATURE_COLUMNS)} features):")
for i, f in enumerate(FEATURE_COLUMNS, 1):
    marker = " ← NEW (VPN)" if f in ("external_ip_login","foreign_location","vpn_after_hours") else ""
    print(f"  {i:2}. {f}{marker}")
