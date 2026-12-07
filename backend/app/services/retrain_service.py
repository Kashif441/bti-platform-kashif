"""
app/services/retrain_service.py
Full ML Retraining Pipeline - 6 steps:
  1. Collect   - CERT CSVs + real NormalizedEvent rows from PostgreSQL
  2. Label     - pseudo-labels from existing model + real RiskScore labels
  3. Train     - XGBoost (supervised) + LSTM (unsupervised)
  4. Evaluate  - AUROC comparison: candidate vs current
  5. Swap      - hot-reload if candidate is better, backup old
  6. Log       - retrain_log row + audit record + admin email
"""
import os
import gc
import json
import time
import shutil
import logging
import numpy as np
import pandas as pd
import joblib
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

logger = logging.getLogger("bti.retrain")

# ── Paths ─────────────────────────────────────────────────────────────────────
BASE_DIR      = Path(__file__).parent.parent
ARTIFACTS_DIR = BASE_DIR / "ml_artifacts"
CERT_DIR      = BASE_DIR.parent.parent / "data" / "cert_dataset"

FEATURE_COLUMNS = [
    "login_count", "after_hours_logins", "logoff_count", "file_ops_count",
    "exe_file_count", "http_count", "unique_urls", "device_events",
    "emails_sent", "emails_after_hours", "avg_attachments",
    "session_ratio", "after_hrs_ratio",
]

WORK_START = 9
WORK_END   = 18

# Minimum AUROC improvement required to promote candidate model
MIN_AUROC_IMPROVEMENT = 0.005
# Minimum recall on insider class before promoting
MIN_RECALL = 0.30
# Contamination rate used for pseudo-labeling (top X% = insider)
CONTAMINATION = 0.05
# Minimum real (DB-sourced) rows required before an admin-triggered retrain is allowed,
# unless the CERT dataset files are also present - protects against overfitting a
# production model to a handful of demo/seed rows.
MIN_REAL_ROWS_WITHOUT_CERT = 200


# ─────────────────────────────────────────────────────────────────────────────
# Step 1 - Data Collection
# ─────────────────────────────────────────────────────────────────────────────

def _load_cert_features() -> pd.DataFrame:
    """Build daily feature matrix from CERT v4.2 CSVs."""
    logger.info("[RETRAIN] Loading CERT features from %s", CERT_DIR)
    daily = pd.DataFrame()

    def _read(fname, cols=None):
        p = CERT_DIR / fname
        if not p.exists():
            logger.warning("[RETRAIN] %s not found, skipping", fname)
            return None
        kw = {"low_memory": False}
        if cols:
            kw["usecols"] = cols
        df = pd.read_csv(p, **kw)
        df["date"] = pd.to_datetime(df["date"], infer_datetime_format=True, errors="coerce")
        df["date_only"] = df["date"].dt.date
        df["hour"]      = df["date"].dt.hour
        return df

    # logon
    df = _read("logon.csv", ["user", "date", "activity"])
    if df is not None:
        after = (~df["hour"].between(WORK_START, WORK_END - 1)).astype(int)
        logon  = df[df.get("activity", pd.Series()) == "Logon"] if "activity" in df.columns else df
        logoff = df[df.get("activity", pd.Series()) == "Logoff"] if "activity" in df.columns else pd.DataFrame()
        t = logon.groupby(["user","date_only"]).size().rename("login_count").reset_index()
        t2 = df[after.astype(bool)].groupby(["user","date_only"]).size().rename("after_hours_logins").reset_index()
        daily = t.merge(t2, on=["user","date_only"], how="left")
        if not logoff.empty:
            t3 = logoff.groupby(["user","date_only"]).size().rename("logoff_count").reset_index()
            daily = daily.merge(t3, on=["user","date_only"], how="left")
        del df, t, t2; gc.collect()

    if daily.empty:
        logger.warning("[RETRAIN] logon.csv empty or missing - CERT features unavailable")
        return pd.DataFrame()

    # file
    df = _read("file.csv", ["user", "date"])
    if df is not None:
        t = df.groupby(["user","date_only"]).size().rename("file_ops_count").reset_index()
        daily = daily.merge(t, on=["user","date_only"], how="left")
        del df, t; gc.collect()

    # http
    df = _read("http.csv", ["user", "date"])
    if df is not None:
        t = df.groupby(["user","date_only"]).size().rename("http_count").reset_index()
        t2 = df.groupby(["user","date_only"])["date_only"].nunique().rename("unique_urls").reset_index()
        daily = daily.merge(t, on=["user","date_only"], how="left")
        daily = daily.merge(t2, on=["user","date_only"], how="left")
        del df, t, t2; gc.collect()

    # device
    df = _read("device.csv", ["user", "date"])
    if df is not None:
        t = df.groupby(["user","date_only"]).size().rename("device_events").reset_index()
        daily = daily.merge(t, on=["user","date_only"], how="left")
        del df, t; gc.collect()

    # email
    df = _read("email.csv", ["user", "date"])
    if df is not None:
        t = df.groupby(["user","date_only"]).size().rename("emails_sent").reset_index()
        daily = daily.merge(t, on=["user","date_only"], how="left")
        del df, t; gc.collect()

    daily = daily.fillna(0)
    daily["exe_file_count"]    = 0
    daily["unique_urls"]       = daily.get("unique_urls", 0)
    daily["emails_after_hours"]= 0
    daily["avg_attachments"]   = 0.0
    daily["session_ratio"]     = (daily.get("logoff_count", 0) / (daily.get("login_count", 1) + 1)).clip(upper=10.0)
    daily["after_hrs_ratio"]   = (daily.get("after_hours_logins", 0) / (daily.get("login_count", 1) + 1)).clip(upper=1.0)

    logger.info("[RETRAIN] CERT features: %d rows", len(daily))
    return daily[["user", "date_only"] + FEATURE_COLUMNS]


def _load_real_features(db) -> pd.DataFrame:
    """Pull real NormalizedEvent rows from PostgreSQL and aggregate into daily features."""
    from app.models.event import NormalizedEvent
    from app.models.risk import RiskScore

    logger.info("[RETRAIN] Loading real event features from PostgreSQL...")

    try:
        events = db.query(NormalizedEvent).all()
        if not events:
            logger.info("[RETRAIN] No real events in DB.")
            return pd.DataFrame()

        rows = []
        for e in events:
            feat = e.detail or {}
            rows.append({
                "user": str(e.user_id),
                "date_only": e.timestamp.date() if e.timestamp else None,
                "event_type": e.event_type or "",
                "bytes_transferred": int(e.bytes_transferred or 0),
                "login_count":        int(feat.get("login_count", 0)),
                "after_hours_logins": int(feat.get("after_hours_logins", 0)),
                "logoff_count":       int(feat.get("logoff_count", 0)),
                "file_ops_count":     int(feat.get("file_ops_count", 0)),
                "exe_file_count":     int(feat.get("exe_file_count", 0)),
                "http_count":         int(feat.get("http_count", 0)),
                "unique_urls":        int(feat.get("unique_urls", 0)),
                "device_events":      int(feat.get("device_events", 0)),
                "emails_sent":        int(feat.get("emails_sent", 0)),
                "emails_after_hours": int(feat.get("emails_after_hours", 0)),
                "avg_attachments":    float(feat.get("avg_attachments", 0.0)),
                "session_ratio":      float(feat.get("session_ratio", 0.0)),
                "after_hrs_ratio":    float(feat.get("after_hrs_ratio", 0.0)),
            })

        df = pd.DataFrame(rows).dropna(subset=["date_only"])

        # Aggregate to daily level per user
        agg = df.groupby(["user","date_only"])[FEATURE_COLUMNS].max().reset_index()

        # Attach risk labels: HIGH/CRITICAL → insider=1
        risk_map = {}
        risk_rows = db.query(RiskScore).all()
        for r in risk_rows:
            band = str(getattr(r.risk_band, "value", r.risk_band) or "")
            if band.upper() in ("HIGH", "CRITICAL"):
                risk_map[str(r.user_id)] = 1
            elif str(r.user_id) not in risk_map:
                risk_map[str(r.user_id)] = 0

        # Override with analyst verdicts - highest quality labels available
        # false_positive = analyst confirmed this user is normal (label=0)
        # true_positive  = analyst confirmed this user is insider (label=1)
        try:
            from app.models.feedback import AnalystFeedback
            verdicts = db.query(AnalystFeedback).all()
            fp_count = tp_count = 0
            for v in verdicts:
                uid = str(v.user_id)
                if v.verdict == "false_positive":
                    risk_map[uid] = 0
                    fp_count += 1
                elif v.verdict == "true_positive":
                    risk_map[uid] = 1
                    tp_count += 1
            if verdicts:
                logger.info("[RETRAIN] Analyst overrides applied: %d FP (normal) + %d TP (insider)", fp_count, tp_count)
        except Exception as fb_err:
            logger.warning("[RETRAIN] Could not load analyst feedback: %s", fb_err)

        agg["label"] = agg["user"].map(risk_map).fillna(0).astype(int)
        logger.info("[RETRAIN] Real features: %d rows (%d insiders)", len(agg), agg["label"].sum())
        return agg

    except Exception as e:
        logger.error("[RETRAIN] Real feature load failed: %s", e)
        return pd.DataFrame()


# ─────────────────────────────────────────────────────────────────────────────
# Step 2 - Pseudo-label CERT data using current model
# ─────────────────────────────────────────────────────────────────────────────

def _pseudo_label_cert(cert_df: pd.DataFrame) -> pd.DataFrame:
    """Score CERT rows with current XGBoost model; top CONTAMINATION% = insider."""
    if cert_df.empty:
        return cert_df
    try:
        from app.services.xgboost_service import XGBoostService
        svc = XGBoostService.get_instance()
        X = cert_df[FEATURE_COLUMNS].values.astype(np.float32)
        X_scaled = svc.scaler.transform(X)
        probs = svc.model.predict_proba(X_scaled)[:, 1]
        threshold = np.percentile(probs, (1 - CONTAMINATION) * 100)
        cert_df = cert_df.copy()
        cert_df["label"] = (probs >= threshold).astype(int)
        n_pos = int(cert_df["label"].sum())
        logger.info("[RETRAIN] Pseudo-labels: %d insiders / %d total (threshold=%.4f)", n_pos, len(cert_df), threshold)
    except Exception as e:
        logger.warning("[RETRAIN] Pseudo-labeling failed: %s - using all-normal labels", e)
        cert_df = cert_df.copy()
        cert_df["label"] = 0
    return cert_df


# ─────────────────────────────────────────────────────────────────────────────
# Step 3 - Train XGBoost
# ─────────────────────────────────────────────────────────────────────────────

def _train_xgboost(X_train, y_train, X_test, y_test, out_dir: Path):
    """Train XGBoost classifier, save candidate artifacts, return AUROC."""
    from xgboost import XGBClassifier
    from sklearn.preprocessing import StandardScaler
    from sklearn.metrics import roc_auc_score

    logger.info("[RETRAIN] Training XGBoost on %d rows (%d insiders)...", len(X_train), int(y_train.sum()))

    scaler = StandardScaler()
    X_tr_s = scaler.fit_transform(X_train)
    X_te_s = scaler.transform(X_test)

    insider_ratio = max(float(y_train.sum()), 1) / max(len(y_train) - float(y_train.sum()), 1)
    scale_pos = max(1.0, 1.0 / insider_ratio) if insider_ratio < 1.0 else 1.0

    model = XGBClassifier(
        n_estimators=200,
        max_depth=6,
        learning_rate=0.1,
        scale_pos_weight=scale_pos,
        use_label_encoder=False,
        eval_metric="logloss",
        random_state=42,
        verbosity=0,
    )
    model.fit(X_tr_s, y_train)

    probs = model.predict_proba(X_te_s)[:, 1]
    auroc = float(roc_auc_score(y_test, probs)) if y_test.sum() > 0 else 0.0
    logger.info("[RETRAIN] XGBoost candidate AUROC: %.4f", auroc)

    joblib.dump(model,  out_dir / "xgb_model_candidate.pkl")
    joblib.dump(scaler, out_dir / "xgb_scaler_candidate.pkl")

    return auroc


# ─────────────────────────────────────────────────────────────────────────────
# Step 3b - Train LSTM (unsupervised, normal-behavior sequences only)
# ─────────────────────────────────────────────────────────────────────────────

def _train_lstm(X_normal: np.ndarray, X_test: np.ndarray, y_test: np.ndarray, out_dir: Path):
    """Train LSTM Autoencoder on normal rows only, evaluate AUROC, save candidate."""
    try:
        import tensorflow as tf
        from sklearn.preprocessing import MinMaxScaler
        from sklearn.metrics import roc_auc_score

        logger.info("[RETRAIN] Training LSTM on %d normal-behavior rows...", len(X_normal))

        scaler = MinMaxScaler()
        X_n_s = scaler.fit_transform(X_normal)

        WINDOW  = 10
        N_FEAT  = X_normal.shape[1]

        # Build sequences from normal data
        def make_sequences(arr, window):
            seqs = []
            for i in range(len(arr) - window + 1):
                seqs.append(arr[i:i + window])
            return np.array(seqs, dtype=np.float32)

        seqs = make_sequences(X_n_s, WINDOW)
        if len(seqs) < 20:
            logger.warning("[RETRAIN] Not enough normal sequences (%d) - skipping LSTM retrain", len(seqs))
            return None

        # Build architecture (same as LSTMService)
        from app.services.lstm_service import LSTMService
        model = LSTMService._build_architecture(WINDOW, N_FEAT)

        cb = tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=5, restore_best_weights=True)
        model.fit(
            seqs, seqs,
            epochs=30,
            batch_size=32,
            validation_split=0.1,
            callbacks=[cb],
            verbose=0,
        )

        # Evaluate on test set
        if len(X_test) > WINDOW and y_test.sum() > 0:
            X_te_s = scaler.transform(X_test)
            te_seqs = make_sequences(X_te_s, WINDOW)
            te_y    = y_test[WINDOW - 1:][:len(te_seqs)]
            recon   = model.predict(te_seqs, verbose=0)
            errors  = np.mean(np.square(te_seqs - recon), axis=(1, 2))
            auroc   = float(roc_auc_score(te_y, errors)) if te_y.sum() > 0 else 0.5
        else:
            auroc = 0.5

        threshold = float(np.percentile(
            np.mean(np.square(seqs - model.predict(seqs, verbose=0)), axis=(1, 2)),
            95
        ))

        logger.info("[RETRAIN] LSTM candidate AUROC: %.4f  threshold: %.6f", auroc, threshold)

        model.save(out_dir / "lstm_model_candidate.keras")
        joblib.dump(scaler, out_dir / "lstm_scaler_candidate.pkl")

        config_path = ARTIFACTS_DIR / "lstm_threshold.json"
        existing = {}
        if config_path.exists():
            with open(config_path) as f:
                existing = json.load(f)

        with open(out_dir / "lstm_threshold_candidate.json", "w") as f:
            json.dump({
                **existing,
                "threshold":     threshold,
                "auroc":         auroc,
                "window_size":   WINDOW,
                "feature_columns": FEATURE_COLUMNS,
            }, f, indent=2)

        return auroc

    except Exception as e:
        logger.error("[RETRAIN] LSTM training failed: %s", e)
        return None


# ─────────────────────────────────────────────────────────────────────────────
# Step 4 - Evaluate: compare candidate vs current
# ─────────────────────────────────────────────────────────────────────────────

def _get_current_auroc():
    """Read current XGBoost and LSTM AUROC from saved artifacts."""
    xgb_auroc  = 0.7941   # known baseline (CERT r4.2)
    lstm_auroc = 0.8048   # known baseline (CERT r6.2)

    try:
        cfg = ARTIFACTS_DIR / "lstm_threshold.json"
        if cfg.exists():
            with open(cfg) as f:
                data = json.load(f)
                lstm_auroc = float(data.get("auroc", lstm_auroc))
    except Exception:
        pass

    return xgb_auroc, lstm_auroc


# ─────────────────────────────────────────────────────────────────────────────
# Step 5 - Swap: promote candidate to production
# ─────────────────────────────────────────────────────────────────────────────

def _promote_xgboost(out_dir: Path):
    # Backup current
    src_model  = ARTIFACTS_DIR / "xgb_model.pkl"
    src_scaler = ARTIFACTS_DIR / "xgb_scaler.pkl"
    if src_model.exists():
        shutil.copy2(src_model,  ARTIFACTS_DIR / "xgb_model_prev.pkl")
    if src_scaler.exists():
        shutil.copy2(src_scaler, ARTIFACTS_DIR / "xgb_scaler_prev.pkl")

    # Promote candidate
    shutil.copy2(out_dir / "xgb_model_candidate.pkl",  src_model)
    shutil.copy2(out_dir / "xgb_scaler_candidate.pkl", src_scaler)

    # Hot-reload singleton
    from app.services.xgboost_service import XGBoostService
    XGBoostService.get_instance().reload()
    logger.info("[RETRAIN] XGBoost promoted and reloaded.")


def _promote_lstm(out_dir: Path):
    src_model     = ARTIFACTS_DIR / "lstm_model.keras"
    src_scaler    = ARTIFACTS_DIR / "lstm_scaler.pkl"
    src_threshold = ARTIFACTS_DIR / "lstm_threshold.json"

    if src_model.exists():
        shutil.copy2(src_model,     ARTIFACTS_DIR / "lstm_model_prev.keras")
    if src_scaler.exists():
        shutil.copy2(src_scaler,    ARTIFACTS_DIR / "lstm_scaler_prev.pkl")
    if src_threshold.exists():
        shutil.copy2(src_threshold, ARTIFACTS_DIR / "lstm_threshold_prev.json")

    shutil.copy2(out_dir / "lstm_model_candidate.keras",       src_model)
    shutil.copy2(out_dir / "lstm_scaler_candidate.pkl",        src_scaler)
    shutil.copy2(out_dir / "lstm_threshold_candidate.json",    src_threshold)

    from app.services.lstm_service import LSTMService
    LSTMService.get_instance().reload()
    logger.info("[RETRAIN] LSTM promoted and reloaded.")


# ─────────────────────────────────────────────────────────────────────────────
# Main Orchestrator
# ─────────────────────────────────────────────────────────────────────────────

def run_retraining(triggered_by: str = "manual", db=None) -> dict:
    """
    Full 6-step retraining pipeline.
    Returns a dict with status, AUROC before/after, promoted flag.
    """
    from app.core.database import SessionLocal
    from app.models.retrain_log import RetrainLog
    from app.services.audit_service import write_audit
    from sklearn.model_selection import train_test_split

    start_time = time.time()
    close_db = False
    if db is None:
        db = SessionLocal()
        close_db = True

    # Create running log entry
    log = RetrainLog(
        triggered_by=triggered_by,
        status="running",
    )
    db.add(log)
    db.commit()
    db.refresh(log)

    out_dir = ARTIFACTS_DIR / "candidates"
    out_dir.mkdir(exist_ok=True)

    result = {
        "log_id": log.id,
        "status": "failed",
        "promoted": False,
        "xgb_auroc_before": None,
        "xgb_auroc_after":  None,
        "lstm_auroc_before": None,
        "lstm_auroc_after":  None,
        "cert_rows": 0,
        "real_rows": 0,
        "rejection_reason": None,
    }

    try:
        # ── Step 1: Collect ───────────────────────────────────────────────────
        cert_df = _load_cert_features()
        real_df = _load_real_features(db)

        result["cert_rows"] = len(cert_df)
        result["real_rows"] = len(real_df)

        if cert_df.empty and real_df.empty:
            raise ValueError("No training data available - CERT CSVs missing and no DB events.")

        if cert_df.empty and len(real_df) < MIN_REAL_ROWS_WITHOUT_CERT:
            raise ValueError(
                f"Not enough real data yet ({len(real_df)} rows) - need at least "
                f"{MIN_REAL_ROWS_WITHOUT_CERT} real events before retraining without the CERT dataset. "
                f"This prevents overfitting production models to a small demo/seed dataset."
            )

        # ── Step 2: Label ─────────────────────────────────────────────────────
        if not cert_df.empty:
            cert_df = _pseudo_label_cert(cert_df)

        # Combine CERT + real
        frames = []
        if not cert_df.empty:
            frames.append(cert_df[FEATURE_COLUMNS + ["label"]])
        if not real_df.empty:
            frames.append(real_df[FEATURE_COLUMNS + ["label"]])

        combined = pd.concat(frames, ignore_index=True).dropna()
        X = combined[FEATURE_COLUMNS].values.astype(np.float32)
        y = combined["label"].values.astype(int)

        logger.info("[RETRAIN] Combined dataset: %d rows, %d insiders (%.1f%%)",
                    len(X), int(y.sum()), 100 * y.mean())

        if len(X) < 50:
            raise ValueError(f"Too few training rows ({len(X)}) - need at least 50.")

        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.2, random_state=42,
            stratify=y if y.sum() >= 2 else None
        )

        # ── Get current AUROCs ────────────────────────────────────────────────
        xgb_before, lstm_before = _get_current_auroc()
        result["xgb_auroc_before"]  = xgb_before
        result["lstm_auroc_before"] = lstm_before

        # ── Step 3a: Train XGBoost ────────────────────────────────────────────
        xgb_after = _train_xgboost(X_train, y_train, X_test, y_test, out_dir)
        result["xgb_auroc_after"] = xgb_after

        # ── Step 3b: Train LSTM ───────────────────────────────────────────────
        normal_mask = y_train == 0
        X_normal = X_train[normal_mask]
        lstm_after = _train_lstm(X_normal, X_test, y_test, out_dir)
        result["lstm_auroc_after"] = lstm_after

        # ── Step 4: Evaluate ──────────────────────────────────────────────────
        xgb_improved  = xgb_after  > (xgb_before  + MIN_AUROC_IMPROVEMENT)
        lstm_improved = lstm_after is not None and lstm_after > (lstm_before + MIN_AUROC_IMPROVEMENT)

        if not xgb_improved and not lstm_improved:
            result["status"]           = "rejected"
            result["rejection_reason"] = (
                f"XGBoost: {xgb_after:.4f} vs {xgb_before:.4f} (Δ{xgb_after - xgb_before:+.4f}). "
                f"LSTM: {lstm_after:.4f} vs {lstm_before:.4f} - neither improved by {MIN_AUROC_IMPROVEMENT}."
            ) if lstm_after else (
                f"XGBoost: {xgb_after:.4f} vs {xgb_before:.4f} - did not improve by {MIN_AUROC_IMPROVEMENT}."
            )
            logger.info("[RETRAIN] Candidate rejected: %s", result["rejection_reason"])
        else:
            # ── Step 5: Swap ──────────────────────────────────────────────────
            if xgb_improved:
                _promote_xgboost(out_dir)
            if lstm_improved:
                _promote_lstm(out_dir)

            # Reinit SHAP after model swap
            try:
                from app.services.shap_explainer import init_shap_explainers
                from app.services.isolation_forest_service import IsolationForestService
                from app.services.xgboost_service import XGBoostService
                from app.services.lstm_service import LSTMService
                import numpy as _np
                from app.services.shap_explainer import FEATURE_NAMES
                if_svc   = IsolationForestService.get_instance()
                lstm_svc = LSTMService.get_instance()
                lstm_bg  = _np.zeros((50, 10, len(FEATURE_NAMES)), dtype=_np.float32)
                if lstm_svc.scaler:
                    flat = lstm_bg.reshape(-1, len(FEATURE_NAMES))
                    flat = lstm_svc.scaler.transform(flat)
                    lstm_bg = flat.reshape(50, 10, len(FEATURE_NAMES)).astype(_np.float32)
                init_shap_explainers(if_svc.model, lstm_svc.model, background_data=lstm_bg)
                logger.info("[RETRAIN] SHAP explainers reinitialised after model swap.")
            except Exception as shap_err:
                logger.warning("[RETRAIN] SHAP reinit after retrain failed: %s", shap_err)

            result["status"]   = "completed"
            result["promoted"] = True

        # ── Step 6: Log ───────────────────────────────────────────────────────
        duration = time.time() - start_time
        log.status              = result["status"]
        log.xgb_auroc_before    = result["xgb_auroc_before"]
        log.xgb_auroc_after     = result["xgb_auroc_after"]
        log.lstm_auroc_before   = result["lstm_auroc_before"]
        log.lstm_auroc_after    = result["lstm_auroc_after"]
        log.cert_rows           = result["cert_rows"]
        log.real_rows           = result["real_rows"]
        log.total_rows          = result["cert_rows"] + result["real_rows"]
        log.promoted            = result["promoted"]
        log.rejection_reason    = result.get("rejection_reason")
        log.duration_seconds    = round(duration, 2)
        log.completed_at        = datetime.now(timezone.utc)
        db.commit()

        write_audit(
            db=db,
            actor=triggered_by,
            action="MODELS_RETRAINED",
            entity_type="SYSTEM",
            entity_id=log.id,
            detail={
                "status":           result["status"],
                "promoted":         result["promoted"],
                "xgb_auroc_before": result["xgb_auroc_before"],
                "xgb_auroc_after":  result["xgb_auroc_after"],
                "lstm_auroc_before":result["lstm_auroc_before"],
                "lstm_auroc_after": result["lstm_auroc_after"],
                "rows_used":        log.total_rows,
                "duration_s":       log.duration_seconds,
            },
        )

        # Email admin
        try:
            from app.services.email_service import send_retrain_notification
            send_retrain_notification(result)
        except Exception as mail_err:
            logger.warning("[RETRAIN] Email notification failed: %s", mail_err)

        logger.info("[RETRAIN] Done in %.1fs - status=%s promoted=%s", duration, result["status"], result["promoted"])

    except Exception as e:
        logger.error("[RETRAIN] Pipeline error: %s", e, exc_info=True)
        result["status"]           = "failed"
        result["rejection_reason"] = str(e)
        try:
            log.status           = "failed"
            log.rejection_reason = str(e)
            log.duration_seconds = round(time.time() - start_time, 2)
            log.completed_at     = datetime.now(timezone.utc)
            db.commit()
        except Exception:
            db.rollback()
    finally:
        if close_db:
            db.close()
        # Clean up candidate files
        try:
            shutil.rmtree(out_dir, ignore_errors=True)
        except Exception:
            pass

    return result
