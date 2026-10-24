"""
app/workers/pipeline_worker.py
End-to-End Orchestrator: Chains Ingestion -> Baseline -> Anomaly -> Risk -> SHAP -> Alerts -> Audit.
(Kashif - Day 8 Deliverable).
"""
import os
import json
import logging
import time
from typing import Dict, Any, Optional
import pika
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.risk import RiskScore
from app.models.anomaly import AnomalyScore
from app.services.risk_engine import (
    compute_context_score,
    fuse_signals,
    sigmoid_transform,
    to_display_score,
    classify_band,
    asset_tier_to_signal_d
)

logger = logging.getLogger("bti.pipeline")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")


def get_asset_tier(event_data: Dict[str, Any]) -> str:
    """Extract or determine asset criticality tier string (e.g. 'TIER1', 'TIER2', 'TIER3')."""
    try:
        from app.services.asset_service import get_asset_tier_for_event
        res = get_asset_tier_for_event(event_data)
        if isinstance(res, int):
            return f"TIER{res}"
        return str(res)
    except Exception:
        raw_val = event_data.get("asset_tier", event_data.get("features", {}).get("asset_tier_max", "TIER2"))
        if isinstance(raw_val, int):
            return f"TIER{raw_val}"
        return str(raw_val)



def calculate_baseline_deviation(user_id: str, features: Dict[str, Any]) -> float:
    """Computes behavioral deviation (Signal B) against historical rolling baseline."""
    try:
        from app.services.baseline_service import compute_deviation
        return float(compute_deviation(user_id, features))
    except Exception as e:
        logger.debug(f"Baseline service deviation fallback for {user_id}: {e}")
        copy_dev = min(1.0, float(features.get("file_copy_count", 0)) / 25.0)
        upload_dev = min(1.0, float(features.get("http_upload_bytes", 0)) / 5000000.0)
        return round(max(copy_dev, upload_dev) * 0.85, 4)


def perform_ml_inference(features: Dict[str, Any], sequence: Optional[list] = None) -> Dict[str, float]:
    """Computes ML anomaly score (Signal A) fusing Isolation Forest and LSTM.
    Returns dict with if_score, lstm_score, and fused signal_a."""
    if_score = 0.0
    try:
        from app.services.xgboost_service import XGBoostService
        xgb_svc = XGBoostService.get_instance()
        if_score = float(xgb_svc.predict(features))
    except Exception as if_err:
        logger.debug(f"XGBoost inference fallback: {if_err}")
        raw_vol = features.get("http_upload_bytes", 0) + features.get("download_volume_mb", 0) * 1024 * 1024
        if_score = 0.85 if raw_vol > 10000000 else 0.25

    lstm_score = 0.0
    if sequence:
        try:
            from app.services.lstm_service import LSTMService
            lstm_svc = LSTMService.get_instance()
            lstm_res = lstm_svc.predict_sequence(sequence)
            lstm_score = float(lstm_res.get("anomaly_score", 0.0))
        except Exception as lstm_err:
            logger.debug(f"LSTM sequence inference fallback: {lstm_err}")

    # Use evaluated best weights: LSTM=1.0, IF=0.0 (from lstm_threshold.json v2)
    if lstm_score > 0.0:
        signal_a = round(lstm_score, 4)
    else:
        signal_a = round(if_score, 4)  # LSTM unavailable, fall back to IF only

    return {"if_score": round(if_score, 4), "lstm_score": round(lstm_score, 4), "signal_a": signal_a}


def invalidate_heatmap_cache():
    """Invalidates cached department risk heatmaps in Redis when new threat scores are computed."""
    try:
        import redis
        redis_host = os.getenv("REDIS_HOST", "localhost")
        redis_port = int(os.getenv("REDIS_PORT", "6379"))
        r = redis.Redis(host=redis_host, port=redis_port, db=0, socket_timeout=1)
        keys = r.keys("heatmap:*")
        if keys:
            r.delete(*keys)
            logger.info(f"Invalidated {len(keys)} Redis heatmap cache keys.")
    except Exception as redis_err:
        logger.debug(f"Redis cache invalidation skipped: {redis_err}")


def process_event(event_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Executes the sequential 15-step insider threat pipeline on a single ingested event:
    1. Asset Tier Enrichment -> Signal D
    2. Baseline Deviation -> Signal B
    3. ML Inference (IF + LSTM) -> Signal A
    4. Context Indicators -> Signal C
    5. Multi-Signal Risk Fusion (R) -> Sigmoid Calibration (P) -> Display Score (0-100) -> Risk Band
    6. Persist RiskScore in PostgreSQL
    7. High-Risk Explainability (SHAP top-5 + Plain Language Narrative + MITRE ATT&CK Mapping)
    8. Multi-Channel Alert Dispatch & Auto-Incident creation
    9. Heatmap Cache Invalidation
    10. Audit Log Trail
    """
    db: Session = SessionLocal()
    try:
        user_id = str(event_data.get("user_id", "ANONYMOUS"))
        features = event_data.get("features", {})
        event_type = str(event_data.get("event_type", ""))
        hostname = str(event_data.get("metadata", {}).get("host", "") or
                       event_data.get("detail", {}).get("host_pc", "") or
                       event_data.get("device_id", ""))

        # Update heartbeat on every event — agent is alive
        try:
            from app.services.heartbeat_monitor import update_heartbeat
            if user_id and user_id != "ANONYMOUS":
                update_heartbeat(int(user_id))
        except Exception:
            pass

        # Graceful shutdown — mark user offline, skip full pipeline
        if event_type == "AGENT_SHUTDOWN":
            try:
                import redis as redis_lib
                from app.core.config import settings as _settings
                r = redis_lib.from_url(_settings.REDIS_URL)
                r.setex(f"agent_offline:{user_id}", 86400, "graceful")  # 24h TTL
                logger.info("AGENT_SHUTDOWN received for user %s — marked gracefully offline", user_id)
            except Exception as _e:
                logger.warning("Could not set agent_offline key: %s", _e)
            return {}

        # Step 1: Asset Tier -> Signal D
        tier = get_asset_tier(event_data)
        signal_d = asset_tier_to_signal_d(tier)

        # Step 2: Baseline Deviation -> Signal B
        signal_b = calculate_baseline_deviation(user_id, features)

        # Step 3: ML Anomaly Inference -> Signal A (+ individual IF/LSTM scores)
        sequence = event_data.get("sequence")
        ml_result = perform_ml_inference(features, sequence)
        signal_a  = ml_result["signal_a"]
        if_score  = ml_result["if_score"]
        lstm_score = ml_result["lstm_score"]

        # Step 4: Contextual Indicators -> Signal C
        context_dict = event_data.get("context_indicators", {})
        signal_c = compute_context_score(context_dict)

        # Step 5: Multi-Signal Risk Fusion (R) -> Calibrated Prob (P) -> Display Score
        raw_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
        prob_p = sigmoid_transform(raw_r)
        display_score = to_display_score(prob_p)
        risk_band = classify_band(display_score)

        # Step 6: Persist Risk Score record (with probability_p and weight snapshot)
        from app.services.risk_engine import get_current_weights
        w = get_current_weights()
        risk_record = RiskScore(
            user_id=user_id,
            signal_a=signal_a,
            signal_b=signal_b,
            signal_c=signal_c,
            signal_d=signal_d,
            raw_score_r=raw_r,
            probability_p=prob_p,
            risk_band=risk_band,
            alpha=w.get("alpha"),
            beta=w.get("beta"),
            gamma=w.get("gamma"),
            delta=w.get("delta"),
            context_snapshot=context_dict
        )
        db.add(risk_record)
        db.commit()
        db.refresh(risk_record)

        # Save individual model scores to AnomalyScore for timeline chart
        try:
            anomaly_record = AnomalyScore(
                user_id=user_id,
                if_score=if_score,
                lstm_score=lstm_score,
                signal_a=signal_a,
            )
            db.add(anomaly_record)
            db.commit()
        except Exception as anom_err:
            logger.warning(f"AnomalyScore save failed: {anom_err}")
            db.rollback()

        explanation_saved = False

        # Step 7: Explainability Layer — generate for all risk bands
        if display_score >= 0:
            try:
                from app.models.explain import EventExplanation
                from app.services.user_explainer import explain_features
                from app.services.mitre_mapper import map_top_features_to_ttps
                from app.services.explanation_formatter import generate_plain_language_summary

                top_reasons = explain_features(features)["top_features"]

                summary = generate_plain_language_summary(
                    user_id=user_id,
                    display_score=display_score,
                    risk_band=risk_band,
                    top_features=top_reasons
                )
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
                explanation_saved = True
                logger.info(f"Generated M5 explanation and MITRE mapping for user {user_id} (Score: {display_score})")
            except Exception as explain_err:
                logger.warning(f"Could not generate M5 explanation: {explain_err}")
                db.rollback()

        # Step 8: Multi-channel Alert Dispatch & Auto-Incident creation
        try:
            from app.services.alert_dispatcher import AlertDispatcher
            dispatcher = AlertDispatcher(db)
            dispatcher.dispatch(
                user_id=user_id,
                signal_a=signal_a,
                risk_score=float(display_score),
                event_type=event_type,
                hostname=hostname,
            )
        except Exception as alert_err:
            logger.warning(f"Alert dispatch failed: {alert_err}")

        # Step 9: Invalidate Redis Heatmap Cache
        if display_score >= 50:
            invalidate_heatmap_cache()

        # Step 10: PostgreSQL Audit Log (matching actor and detail schema)
        try:
            from app.services.audit_service import write_audit
            write_audit(
                db,
                actor=user_id,
                action="EVENT_PIPELINE_PROCESSED",
                entity_type="RISK_SCORE",
                entity_id=int(risk_record.id),
                detail={
                    "display_score": display_score,
                    "risk_band": risk_band,
                    "signals": {"A": signal_a, "B": signal_b, "C": signal_c, "D": signal_d},
                    "explanation_stored": explanation_saved
                },
            )
        except Exception as audit_err:
            logger.warning(f"Audit log write failed: {audit_err}")
            db.rollback()

        logger.info(
            f"Pipeline successfully processed event for '{user_id}': "
            f"Score {display_score}/100 [{risk_band}] | RiskScore ID #{risk_record.id}"
        )

        return {
            "status": "success",
            "user_id": user_id,
            "risk_score_id": risk_record.id,
            "signal_a": signal_a,
            "signal_b": signal_b,
            "signal_c": signal_c,
            "signal_d": signal_d,
            "raw_score_r": raw_r,
            "probability_p": prob_p,
            "display_score": display_score,
            "risk_band": risk_band,
            "explanation_saved": explanation_saved
        }

    except Exception as e:
        logger.error(f"Critical error processing pipeline event: {e}", exc_info=True)
        db.rollback()
        raise e
    finally:
        db.close()


def start_consumer(
    queue_name: str = "raw_events",
    host: Optional[str] = None
):
    """
    Connects to RabbitMQ message broker, declares queue, and listens for streaming events.
    """
    rabbitmq_host = host or os.getenv("RABBITMQ_HOST", "localhost")
    rabbitmq_port = int(os.getenv("RABBITMQ_PORT", "5672"))
    rabbitmq_user = os.getenv("RABBITMQ_USER", "guest")
    rabbitmq_pass = os.getenv("RABBITMQ_PASS", "guest")

    credentials = pika.PlainCredentials(rabbitmq_user, rabbitmq_pass)
    parameters = pika.ConnectionParameters(
        host=rabbitmq_host,
        port=rabbitmq_port,
        credentials=credentials,
        heartbeat=600,
        blocked_connection_timeout=300
    )

    # Initialize SHAP explainers once at worker startup
    try:
        from app.services.isolation_forest_service import IsolationForestService
        from app.services.shap_explainer import init_shap_explainers
        if_svc = IsolationForestService.get_instance()
        init_shap_explainers(if_svc.model)
        logger.info("✅ SHAP TreeExplainer initialized in pipeline worker.")
    except Exception as shap_err:
        logger.warning(f"⚠️ SHAP init warning in worker: {shap_err}")

    def callback(ch, method, _properties, body):
        try:
            payload = json.loads(body.decode("utf-8"))
            logger.info(f"Consumed event from RabbitMQ: user={payload.get('user_id')}")
            process_event(payload)
            ch.basic_ack(delivery_tag=method.delivery_tag)
        except Exception as proc_err:
            logger.error(f"Failed to process consumed message: {proc_err}")
            ch.basic_nack(delivery_tag=method.delivery_tag, requeue=False)

    # The broker is often still booting when this container starts, and connections can drop
    # later; keep reconnecting instead of exiting (which silently stops all risk scoring).
    delay = 2
    while True:
        try:
            connection = pika.BlockingConnection(parameters)
            channel = connection.channel()
            channel.queue_declare(queue=queue_name, durable=True)
            channel.basic_qos(prefetch_count=1)
            channel.basic_consume(queue=queue_name, on_message_callback=callback)
            logger.info(f"Pipeline Worker listening on RabbitMQ queue '{queue_name}' at {rabbitmq_host}:{rabbitmq_port}...")
            delay = 2
            channel.start_consuming()
        except KeyboardInterrupt:
            break
        except Exception as mq_err:
            logger.error(f"RabbitMQ consumer connection failure: {mq_err}. Retrying in {delay}s")
            time.sleep(delay)
            delay = min(delay * 2, 60)


if __name__ == "__main__":
    start_consumer()
