"""
app/workers/pipeline_worker.py
End-to-End Orchestrator: Chains Ingestion -> Baseline -> Anomaly -> Risk -> SHAP -> Alerts -> Audit.
"""
import json
import logging
import pika
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.services.asset_service import get_asset_tier_for_event
from app.services.baseline_service import compute_deviation
from app.services.isolation_forest_service import IsolationForestService
from app.services.lstm_service import LSTMService
from app.services.risk_engine import (
    compute_context_score,
    fuse_signals,
    sigmoid_transform,
    to_display_score,
    classify_band,
    asset_tier_to_signal_d
)
from app.services.alert_dispatcher import dispatch_alert
from app.services.audit_service import write_audit
from app.models.risk import RiskScore
from app.models.explain import EventExplanation
from app.services.shap_explainer import explain_isolation_forest, FEATURE_NAMES
from app.services.mitre_mapper import map_top_features_to_ttps
from app.services.explanation_formatter import generate_plain_language_summary

logger = logging.getLogger("bti.pipeline")


def process_event(event_data: dict):
    """
    Executes full pipeline on one ingested event.
    """
    db: Session = SessionLocal()
    try:
        user_id = event_data.get("user_id")
        features = event_data.get("features", {})

        # 1. Enrich with Asset Tier -> Signal D
        tier = get_asset_tier_for_event(event_data)
        signal_d = asset_tier_to_signal_d(tier)

        # 2. Baseline Deviation -> Signal B
        signal_b = compute_deviation(user_id, features)

        # 3. ML Inference -> Signal A
        if_svc = IsolationForestService.get_instance()
        if_score = if_svc.predict(features)

        lstm_score = 0.0
        seq = event_data.get("sequence")
        if seq:
            lstm_svc = LSTMService.get_instance()
            lstm_res = lstm_svc.predict_sequence(seq)
            lstm_score = float(lstm_res.get("anomaly_score", 0.0))

        signal_a = max(if_score, lstm_score)

        # 4. Context Indicators -> Signal C
        context_dict = event_data.get("context_indicators", {})
        signal_c = compute_context_score(context_dict)

        # 5. Risk Fusion (R) -> Sigmoid (P) -> Display Score
        raw_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
        prob_p = sigmoid_transform(raw_r)
        display_score = to_display_score(prob_p)
        risk_band = classify_band(display_score)

        # 6. Save Risk Score
        risk_record = RiskScore(
            user_id=user_id,
            signal_a=signal_a,
            signal_b=signal_b,
            signal_c=signal_c,
            signal_d=signal_d,
            raw_score_r=raw_r,
            risk_band=risk_band,
            context_snapshot=context_dict
        )
        db.add(risk_record)
        db.commit()
        db.refresh(risk_record)

        # 7. IF Risk >= 60: Trigger SHAP + MITRE Mapping
        if display_score >= 60:
            vec = [features.get(f, 0.0) for f in FEATURE_NAMES]
            shap_res = explain_isolation_forest(vec)
            top_reasons = shap_res.get("top_features", [])
            summary = generate_plain_language_summary(user_id, display_score, risk_band, top_reasons)
            ttps = map_top_features_to_ttps(top_reasons)

            explain_record = EventExplanation(
                risk_score_id=risk_record.id,
                user_id=user_id,
                plain_language_summary=summary,
                top_reasons=top_reasons,
                mitre_ttps=ttps
            )
            db.add(explain_record)
            db.commit()

        # 8. Dispatch Alert (Email / Slack / Auto-Incident)
        dispatch_alert(db, user_id=user_id, display_score=display_score, risk_band=risk_band)

        # 9. Write Audit Log
        write_audit(
            db=db,
            user_id=1,  # System user ID for automated pipeline events, adjust as needed
            action="EVENT_PIPELINE_PROCESSED",
            entity_type="RISK_SCORE",
            entity_id=risk_record.id,
            details={"display_score": display_score, "risk_band": risk_band}
        )

        logger.info(f"Pipeline finished event for {user_id}: Score {display_score} ({risk_band})")

    except Exception as e:
        logger.error(f"Error processing pipeline event: {e}")
        db.rollback()
    finally:
        db.close()
