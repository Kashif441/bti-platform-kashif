"""
app/api/v1/endpoints/anomaly.py
M3 Anomaly Scoring Endpoints (Isolation Forest + LSTM).
"""
import logging
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.risk import RiskScore
from app.models.anomaly import AnomalyScore
from app.models.feedback import AnalystFeedback
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_roles, require_activity_viewer, STAFF_ROLES
from app.services.risk_engine import sigmoid_transform, to_display_score, classify_band

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Anomaly Scoring - M3"])


@router.get("/scores/{user_id}", status_code=200)
def get_anomaly_score(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_activity_viewer(current_user, user_id)
    try:
        r = db.query(AnomalyScore).filter(AnomalyScore.user_id == user_id).order_by(AnomalyScore.id.desc()).first()
        if r:
            return {
                "user_id":   r.user_id,
                "if_score":  r.if_score,
                "lstm_score": r.lstm_score,
                "signal_a":  r.signal_a,
                "is_anomaly": r.signal_a >= 0.5,
                "timestamp": r.scored_at.isoformat() if r.scored_at else datetime.now(timezone.utc).isoformat(),
            }
        # Fallback to risk_scores table
        rs = db.query(RiskScore).filter(RiskScore.user_id == user_id).order_by(RiskScore.id.desc()).first()
        if rs:
            return {
                "user_id":   rs.user_id,
                "signal_a":  rs.signal_a,
                "is_anomaly": rs.signal_a >= 0.5,
                "timestamp": rs.computed_at.isoformat() if rs.computed_at else datetime.now(timezone.utc).isoformat(),
            }
    except Exception as e:
        logger.error(f"Anomaly score lookup error: {e}")

    raise HTTPException(status_code=404, detail=f"No anomaly score recorded for '{user_id}' yet.")


@router.get("/scores/{user_id}/timeline", status_code=200)
def get_anomaly_timeline(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Return real anomaly score history from DB; fallback to synthetic curve if empty."""
    require_activity_viewer(current_user, user_id)
    try:
        records = (
            db.query(AnomalyScore)
            .filter(AnomalyScore.user_id == user_id)
            .order_by(AnomalyScore.scored_at.asc())
            .limit(100)
            .all()
        )
        if records:
            return [
                {
                    "timestamp":   r.scored_at.isoformat() if r.scored_at else None,
                    "date":        r.scored_at.isoformat()[:10] if r.scored_at else None,
                    "if_score":    r.if_score,
                    "lstm_score":  r.lstm_score,
                    "signal_a":    r.signal_a,
                    "raw_score_r": r.signal_a,
                    "display_score": int(round(r.signal_a * 100)),
                    "risk_band":   classify_band(to_display_score(sigmoid_transform(r.signal_a))),
                }
                for r in records
            ]

        # Fall back to risk_scores timeline
        rs_records = (
            db.query(RiskScore)
            .filter(RiskScore.user_id == user_id)
            .order_by(RiskScore.computed_at.asc())
            .limit(100)
            .all()
        )
        if rs_records:
            return [
                {
                    "timestamp":   r.computed_at.isoformat() if r.computed_at else None,
                    "date":        r.computed_at.isoformat()[:10] if r.computed_at else None,
                    "if_score":    r.signal_a,
                    "lstm_score":  r.signal_a,
                    "signal_a":    r.signal_a,
                    "raw_score_r": r.raw_score_r,
                    "display_score": to_display_score(sigmoid_transform(r.raw_score_r)),
                    "risk_band":   str(getattr(r.risk_band, "value", r.risk_band)),
                }
                for r in rs_records
            ]
    except Exception as e:
        logger.error(f"Anomaly timeline error for {user_id}: {e}")

    return []


class PredictIn(BaseModel):
    user_id: str
    features: Dict[str, Any]
    sequence: Optional[List[Any]] = None
    asset_tier: str = "TIER2"
    context_indicators: Optional[Dict[str, bool]] = None


@router.post("/predict", status_code=200)
def predict_anomaly(body: PredictIn, current_user: User = Depends(get_current_user)):
    """
    POST /anomaly/predict - on-demand ML inference.
    Runs Isolation Forest + LSTM without writing to DB.
    """
    require_roles(current_user, STAFF_ROLES)
    try:
        from app.workers.pipeline_worker import perform_ml_inference
        ml_result = perform_ml_inference(body.features, body.sequence)
        signal_a  = float(ml_result.get("signal_a", 0.0))
        return {
            "user_id":    body.user_id,
            "signal_a":   signal_a,
            "if_score":   ml_result.get("if_score", 0.0),
            "lstm_score": ml_result.get("lstm_score", 0.0),
            "is_anomaly": signal_a >= 0.5,
            "threshold":  0.5,
            "timestamp":  datetime.now(timezone.utc).isoformat(),
        }
    except Exception as e:
        logger.error(f"Anomaly predict error: {e}")
        return {"user_id": body.user_id, "signal_a": 0.0, "is_anomaly": False, "error": str(e)}


class FeedbackIn(BaseModel):
    user_id: str
    score_id: Optional[int] = None
    is_false_positive: bool
    analyst_note: Optional[str] = None


@router.get("/feedback/report", status_code=200)
def get_feedback_report(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Precision/recall summary from analyst feedback labels."""
    require_roles(current_user, STAFF_ROLES)
    try:
        all_fb = db.query(AnalystFeedback).all()
        total = len(all_fb)
        tp = sum(1 for f in all_fb if str(getattr(f, "verdict", "")).lower() in ("true_positive", "tp"))
        fp = sum(1 for f in all_fb if str(getattr(f, "verdict", "")).lower() in ("false_positive", "fp"))
        precision = round(tp / (tp + fp), 4) if (tp + fp) > 0 else None
        return {
            "total_feedback": total,
            "true_positives": tp,
            "false_positives": fp,
            "precision": precision,
            "fp_rate": round(fp / total, 4) if total > 0 else None,
        }
    except Exception as e:
        logger.error(f"Feedback report error: {e}")
        return {"total_feedback": 0, "true_positives": 0, "false_positives": 0, "precision": None}


@router.post("/feedback", status_code=200)
def record_feedback(data: FeedbackIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_roles(current_user, STAFF_ROLES)
    try:
        verdict = "false_positive" if data.is_false_positive else "true_positive"
        fb = AnalystFeedback(
            anomaly_score_id=data.score_id or 0,
            user_id=data.user_id,
            verdict=verdict,
            analyst_id=current_user.email,
            notes=data.analyst_note,
        )
        db.add(fb)
        db.commit()
        return {"status": "recorded", "feedback_id": fb.id}
    except Exception as e:
        db.rollback()
        logger.error(f"Feedback store error: {e}")
        raise HTTPException(status_code=500, detail="Could not save the verdict.")


@router.get("/feedback/user/{user_id}", status_code=200)
def get_user_feedback(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_activity_viewer(current_user, user_id)
    rows = (db.query(AnalystFeedback).filter(AnalystFeedback.user_id == user_id)
            .order_by(AnalystFeedback.id.desc()).limit(20).all())
    return [
        {"id": f.id, "verdict": f.verdict, "analyst": f.analyst_id, "notes": f.notes,
         "created_at": f.created_at.isoformat() if f.created_at else None}
        for f in rows
    ]
