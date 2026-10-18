"""
app/api/v1/endpoints/retrain.py
Model Retraining Pipeline — Admin endpoints.

POST /admin/retrain          — trigger retraining now (runs in background thread)
GET  /admin/retrain/status   — current run status (is one running?)
GET  /admin/retrain/history  — list all retrain runs
POST /admin/retrain/rollback — rollback to previous model
"""
import logging
import threading
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.user import User
from app.models.retrain_log import RetrainLog
from app.api.v1.endpoints.auth import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Model Retraining"])

# Global flag — prevents concurrent retraining runs
_retrain_running = False
_retrain_lock    = threading.Lock()


def _require_admin(current_user: User):
    if current_user.role.value not in ("admin",):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required for model retraining.",
        )


# ─────────────────────────────────────────────────────────────────────────────
# POST /admin/retrain — trigger retraining
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/retrain", status_code=202)
def trigger_retrain(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Triggers full ML retraining pipeline in a background thread.
    Returns immediately with log_id — poll /admin/retrain/status to track.
    """
    _require_admin(current_user)

    global _retrain_running
    with _retrain_lock:
        if _retrain_running:
            raise HTTPException(
                status_code=409,
                detail="A retraining run is already in progress. Please wait for it to finish.",
            )
        _retrain_running = True

    triggered_by = current_user.email

    def _run():
        global _retrain_running
        try:
            from app.services.retrain_service import run_retraining
            run_retraining(triggered_by=triggered_by)
        except Exception as e:
            logger.error("Background retrain failed: %s", e)
        finally:
            with _retrain_lock:
                _retrain_running = False

    t = threading.Thread(target=_run, daemon=True)
    t.start()

    logger.info("Retraining triggered by %s", triggered_by)
    return {
        "status":  "accepted",
        "message": "Retraining started in background. Check /admin/retrain/status for progress.",
    }


# ─────────────────────────────────────────────────────────────────────────────
# GET /admin/retrain/status
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/retrain/status", status_code=200)
def get_retrain_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_admin(current_user)

    latest = (
        db.query(RetrainLog)
        .order_by(RetrainLog.id.desc())
        .first()
    )

    return {
        "is_running": _retrain_running,
        "latest": _log_to_dict(latest) if latest else None,
    }


# ─────────────────────────────────────────────────────────────────────────────
# GET /admin/retrain/history
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/retrain/history", status_code=200)
def get_retrain_history(
    limit: int = 20,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_admin(current_user)

    rows = (
        db.query(RetrainLog)
        .order_by(RetrainLog.id.desc())
        .limit(limit)
        .all()
    )
    return [_log_to_dict(r) for r in rows]


# ─────────────────────────────────────────────────────────────────────────────
# POST /admin/retrain/rollback
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/retrain/rollback", status_code=200)
def rollback_model(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Swap production model back to _prev backup."""
    _require_admin(current_user)

    import shutil
    from pathlib import Path
    from app.services.xgboost_service import XGBoostService
    from app.services.lstm_service import LSTMService

    ARTIFACTS = Path(__file__).parent.parent.parent.parent / "ml_artifacts"
    rolled_back = []

    # XGBoost rollback
    prev_model  = ARTIFACTS / "xgb_model_prev.pkl"
    prev_scaler = ARTIFACTS / "xgb_scaler_prev.pkl"
    if prev_model.exists() and prev_scaler.exists():
        shutil.copy2(prev_model,  ARTIFACTS / "xgb_model.pkl")
        shutil.copy2(prev_scaler, ARTIFACTS / "xgb_scaler.pkl")
        XGBoostService.get_instance().reload()
        rolled_back.append("XGBoost")
    else:
        logger.warning("No XGBoost backup found for rollback.")

    # LSTM rollback
    prev_lstm      = ARTIFACTS / "lstm_model_prev.keras"
    prev_l_scaler  = ARTIFACTS / "lstm_scaler_prev.pkl"
    prev_threshold = ARTIFACTS / "lstm_threshold_prev.json"
    if prev_lstm.exists():
        shutil.copy2(prev_lstm,      ARTIFACTS / "lstm_model.keras")
        if prev_l_scaler.exists():
            shutil.copy2(prev_l_scaler,  ARTIFACTS / "lstm_scaler.pkl")
        if prev_threshold.exists():
            shutil.copy2(prev_threshold, ARTIFACTS / "lstm_threshold.json")
        LSTMService.get_instance().reload()
        rolled_back.append("LSTM")
    else:
        logger.warning("No LSTM backup found for rollback.")

    if not rolled_back:
        raise HTTPException(status_code=404, detail="No backup models found. Cannot rollback.")

    # Log it
    from app.services.audit_service import write_audit
    write_audit(
        db=db,
        actor=current_user.email,
        action="MODELS_ROLLED_BACK",
        entity_type="SYSTEM",
        entity_id=0,
        detail={"rolled_back": rolled_back},
    )

    return {
        "status":      "rolled_back",
        "models":      rolled_back,
        "message":     f"Rolled back: {', '.join(rolled_back)}",
    }


# ─────────────────────────────────────────────────────────────────────────────
# Helper
# ─────────────────────────────────────────────────────────────────────────────

def _log_to_dict(r: RetrainLog) -> dict:
    return {
        "id":                r.id,
        "triggered_by":      r.triggered_by,
        "status":            r.status,
        "xgb_auroc_before":  r.xgb_auroc_before,
        "xgb_auroc_after":   r.xgb_auroc_after,
        "lstm_auroc_before": r.lstm_auroc_before,
        "lstm_auroc_after":  r.lstm_auroc_after,
        "cert_rows":         r.cert_rows,
        "real_rows":         r.real_rows,
        "total_rows":        r.total_rows,
        "promoted":          r.promoted,
        "rejection_reason":  r.rejection_reason,
        "duration_seconds":  r.duration_seconds,
        "created_at":        r.created_at.isoformat() if r.created_at else None,
        "completed_at":      r.completed_at.isoformat() if r.completed_at else None,
    }
