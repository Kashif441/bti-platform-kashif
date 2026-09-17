"""
app/api/v1/endpoints/anomaly.py
M3 Anomaly Scoring Endpoints
"""
import logging
from datetime import datetime
from typing import List

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.anomaly import AnomalyScore
from app.schemas.anomaly import (
    AnomalyPredictRequest, AnomalyPredictResponse, AnomalyScoreRecord
)
from app.models.feedback import AnalystFeedback
from app.schemas.feedback import FeedbackSubmitRequest, FeedbackSubmitResponse, FeedbackReportResponse


logger = logging.getLogger(__name__)
router = APIRouter(tags=["Anomaly Scoring — M3"])


# Risk band thresholds
RISK_BANDS = [
    (0.75, "CRITICAL"),
    (0.55, "HIGH"),
    (0.35, "MEDIUM"),
    (0.0,  "LOW"),
]

FEATURE_ORDER = [
    "logon_count", "logoff_count", "after_hours_logons",
    "file_copy_count", "file_delete_count", "usb_connect_count",
    "http_upload_bytes", "http_unique_domains",
    "email_sent_count", "email_recipients_avg", "email_attachment_count",
    "email_external_ratio", "device_print_count",
    "session_duration_hrs", "activity_entropy",
]


def _to_risk_band(score: float) -> str:
    for threshold, band in RISK_BANDS:
        if score >= threshold:
            return band
    return "LOW"


@router.post("/predict", response_model=AnomalyPredictResponse)
def predict_anomaly(
    payload: AnomalyPredictRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> AnomalyPredictResponse:
    """
    POST /api/v1/anomaly/predict

    Calls IsolationForest + (optionally) LSTM, fuses into Signal A,
    persists to anomaly_scores table, returns risk band.
    """
    # ── IsolationForest ────────────────────────────────────────────────────
    if_service = getattr(request.app.state, "if_service", None)
    if if_service is None:
        raise HTTPException(503, "IsolationForest service not loaded.")

    missing = [k for k in FEATURE_ORDER if k not in payload.features]
    if missing:
        raise HTTPException(422, f"Missing features: {missing}")

    feature_dict = {k: payload.features[k] for k in FEATURE_ORDER}
    if_score = float(if_service.predict(feature_dict))

    # ── LSTM (optional) ───────────────────────────────────────────────────
    lstm_score = 0.0
    if payload.sequence is not None:
        lstm_service = getattr(request.app.state, "lstm_service", None)
        if lstm_service is None:
            raise HTTPException(503, "LSTM service not loaded.")
        result = lstm_service.predict_sequence(payload.sequence)
        # predict_sequence returns a dict with "anomaly_score" key (Day 4 format)
        lstm_score = float(result["anomaly_score"])

    # ── Signal A fusion ───────────────────────────────────────────────────
    signal_a  = max(if_score, lstm_score)
    risk_band = _to_risk_band(signal_a)
    scored_at = datetime.utcnow()

    # ── Persist ───────────────────────────────────────────────────────────
    record = AnomalyScore(
        user_id=payload.user_id,
        if_score=if_score,
        lstm_score=lstm_score,
        signal_a=signal_a,
        feature_snapshot=payload.features,
        scored_at=scored_at,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    logger.info("Anomaly scored: user=%s signal_a=%.4f band=%s",
                payload.user_id, signal_a, risk_band)

    return AnomalyPredictResponse(
        user_id=payload.user_id,
        if_score=if_score,
        lstm_score=lstm_score,
        signal_a=signal_a,
        risk_band=risk_band,
        scored_at=scored_at,
    )


@router.get("/scores/{user_id}", response_model=AnomalyScoreRecord)
def get_latest_score(user_id: str, db: Session = Depends(get_db)):
    """GET /api/v1/anomaly/scores/{user_id} — most recent anomaly record."""
    record = (
        db.query(AnomalyScore)
        .filter(AnomalyScore.user_id == user_id)
        .order_by(AnomalyScore.scored_at.desc())
        .first()
    )
    if not record:
        raise HTTPException(404, f"No scores found for user '{user_id}'")
    return record


@router.get("/scores/{user_id}/timeline", response_model=List[AnomalyScoreRecord])
def get_score_timeline(
    user_id: str, limit: int = 100, db: Session = Depends(get_db)
):
    """GET /api/v1/anomaly/scores/{user_id}/timeline — historical time series."""
    return (
        db.query(AnomalyScore)
        .filter(AnomalyScore.user_id == user_id)
        .order_by(AnomalyScore.scored_at.desc())
        .limit(limit)
        .all()
    )

@router.post("/feedback", response_model=FeedbackSubmitResponse, status_code=status.HTTP_201_CREATED)
def submit_feedback(
    payload: FeedbackSubmitRequest,
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/anomaly/feedback
    Analyst records whether an anomaly score was a confirmed True Positive or False Positive.
    """
    feedback = AnalystFeedback(
        anomaly_score_id=payload.anomaly_score_id,
        user_id=payload.user_id,
        verdict=payload.verdict,
        analyst_id=payload.analyst_id,
        notes=payload.notes
    )
    db.add(feedback)
    db.commit()
    db.refresh(feedback)

    return FeedbackSubmitResponse(
        status="recorded",
        analyst_feedback_id=feedback.id,
        verdict=feedback.verdict,
        recorded_at=feedback.created_at
    )


@router.get("/feedback/report", response_model=FeedbackReportResponse)
def get_feedback_report(db: Session = Depends(get_db)):
    """
    GET /api/v1/anomaly/feedback/report
    Calculates live precision metric based on analyst feedback history.
    """
    total = db.query(AnalystFeedback).count()
    tp = db.query(AnalystFeedback).filter(AnalystFeedback.verdict == "true_positive").count()
    fp = db.query(AnalystFeedback).filter(AnalystFeedback.verdict == "false_positive").count()

    precision = round(tp / total, 4) if total > 0 else 0.0

    return FeedbackReportResponse(
        total_reviewed=total,
        true_positives=tp,
        false_positives=fp,
        precision=precision
    )