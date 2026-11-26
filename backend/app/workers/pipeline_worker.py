"""
app/workers/pipeline_worker.py
End-to-End Orchestrator: Chains Ingestion -> Baseline -> Anomaly -> Risk -> SHAP -> Alerts -> Audit.
(Kashif - Day 8 Deliverable).
"""
import os
import json
import logging
import time
import uuid
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, Optional, Tuple
import pika
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, ProgrammingError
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


# ── Phase 3: EPR (Event Processing Record) idempotency ───────────────────────
_EPR_LEASE_SECONDS = 300
# Exactly one additional replay after the initial attempt (approved design).
# attempt_count=1 → initial claim; attempt_count=2 → one replay; >=2 → exhausted.
_EPR_MAX_ATTEMPTS  = 2


def _claim_epr(db: Session, event_id: str, worker_id: str) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Attempt to claim an EPR for processing.
    Returns (True, claim_token, None) if claimed.
    Returns (False, None, skip_reason) if skipped, where skip_reason is one of:
      'complete'     — event already successfully processed
      'active_lease' — another worker holds an active processing lease
      'exhausted'    — max attempt budget reached; event permanently abandoned

    Concurrent first-claim race: SELECT FOR UPDATE locks existing rows only.
    For a novel event_id (no row yet), both workers proceed to INSERT.
    The loser gets IntegrityError from the unique constraint; the caller must
    catch IntegrityError specifically and treat it as a skip — NOT as a
    proceed-without-EPR path.

    Lock order: EPR row lock only here. Advisory lock is acquired later inside
    _complete_epr → write_audit_no_commit, maintaining global lock order.
    """
    row = db.execute(
        text("""
            SELECT id, status, attempt_count, lease_expires_at, error
            FROM event_processing_records
            WHERE event_id = :eid
            FOR UPDATE
        """),
        {"eid": event_id},
    ).first()

    if row is None:
        token = str(uuid.uuid4())
        now = datetime.now(timezone.utc)
        db.execute(
            text("""
                INSERT INTO event_processing_records
                    (event_id, status, worker_id, claimed_at, lease_expires_at, attempt_count, claim_token)
                VALUES (:eid, 'claimed', :wid, :now, :exp, 1, :token)
            """),
            {
                "eid": event_id, "wid": worker_id,
                "now": now, "exp": now + timedelta(seconds=_EPR_LEASE_SECONDS),
                "token": token,
            },
        )
        return True, token, None

    if row.status == "complete":
        return False, None, "complete"

    if row.status == "claimed":
        lease_active = db.execute(
            text("SELECT clock_timestamp() < :exp AS alive"),
            {"exp": row.lease_expires_at},
        ).scalar()
        if lease_active:
            return False, None, "active_lease"

    # status == 'failed' OR lease expired — check attempt budget
    if row.attempt_count >= _EPR_MAX_ATTEMPTS:
        # Distinguish first exhaustion (write audit) from re-encounter (quiet skip).
        if row.status == "failed" and row.error == "Max attempts exceeded":
            # Already exhausted from a prior call; no UPDATE, no duplicate audit.
            return False, None, "exhausted_prior"
        db.execute(
            text("""
                UPDATE event_processing_records
                SET status = 'failed', error = 'Max attempts exceeded'
                WHERE event_id = :eid
            """),
            {"eid": event_id},
        )
        return False, None, "exhausted"

    # Replay claim: new token, increment attempt_count (Model A — increment on claim)
    token = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    db.execute(
        text("""
            UPDATE event_processing_records
            SET status           = 'claimed',
                worker_id        = :wid,
                claimed_at       = :now,
                lease_expires_at = :exp,
                attempt_count    = attempt_count + 1,
                error            = NULL,
                claim_token      = :token
            WHERE event_id = :eid
        """),
        {
            "eid": event_id, "wid": worker_id,
            "now": now, "exp": now + timedelta(seconds=_EPR_LEASE_SECONDS),
            "token": token,
        },
    )
    return True, token, None


def _complete_epr(
    db: Session,
    event_id: str,
    claim_token: str,
    actor: str,
    risk_score_id: int,
    display_score: float,
    risk_band: str,
    signal_a: float,
    signal_b: float,
    signal_c: float,
    signal_d: float,
    explanation_saved: bool,
) -> None:
    """
    Atomic EPR completion + audit write in a single transaction.

    Verifies ownership via claim_token before writing.
    A stale worker whose lease has been superseded by a newer claim will have a
    different claim_token and is rejected here.

    Lock order enforced:
      1. EPR row lock   (SELECT FOR UPDATE)
      2. Advisory lock  (pg_advisory_xact_lock inside write_audit_no_commit)
    Both locks released by the single db.commit().
    """
    from app.services.audit_service import write_audit_no_commit

    # 1. EPR row lock — MUST precede advisory lock; also reads current ownership
    row = db.execute(
        text("""
            SELECT id, status, claim_token
            FROM event_processing_records
            WHERE event_id = :eid FOR UPDATE
        """),
        {"eid": event_id},
    ).first()

    if row is None:
        raise ValueError(f"EPR row not found for event_id={event_id}")
    if row.status != "claimed":
        raise ValueError(
            f"EPR for event_id={event_id} is not claimed (status={row.status}); "
            f"stale completion rejected"
        )
    if row.claim_token != claim_token:
        raise ValueError(
            f"EPR claim_token mismatch for event_id={event_id}; stale worker completion rejected"
        )

    # 2. Advisory lock + audit entry (advisory lock acquired inside write_audit_no_commit)
    write_audit_no_commit(
        db,
        actor=actor,
        action="EVENT_PIPELINE_PROCESSED",
        entity_type="RISK_SCORE",
        entity_id=risk_score_id,
        detail={
            "display_score": display_score,
            "risk_band": risk_band,
            "signals": {"A": signal_a, "B": signal_b, "C": signal_c, "D": signal_d},
            "explanation_stored": explanation_saved,
            "event_id": event_id,
        },
    )

    # 3. Mark EPR complete — token check in WHERE guards against race after the SELECT above
    db.execute(
        text("""
            UPDATE event_processing_records
            SET status = 'complete', completed_at = clock_timestamp()
            WHERE event_id = :eid AND claim_token = :token
        """),
        {"eid": event_id, "token": claim_token},
    )

    # 4. Single commit — audit entry and EPR status update are atomic
    db.commit()


def _fail_epr(db: Session, event_id: str, claim_token: Optional[str], error_msg: str) -> None:
    """
    Mark EPR as failed for the specific claim_token.
    Silently skips if claim_token is None (pre-claim failure) or no longer matches
    (stale worker — a newer worker now owns this event).
    """
    if not claim_token:
        return
    db.execute(
        text("""
            UPDATE event_processing_records
            SET status = 'failed', error = :err
            WHERE event_id = :eid AND claim_token = :token AND status = 'claimed'
        """),
        {"eid": event_id, "token": claim_token, "err": error_msg[:500]},
    )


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
    _event_id = str(event_data.get("event_id", "") or "")
    event_type = str(event_data.get("event_type", ""))
    user_id = str(event_data.get("user_id", "ANONYMOUS"))
    _claim_token: Optional[str] = None

    # AGENT_SHUTDOWN: control signal — no EPR, no pipeline, no DB session needed.
    # Excluded from EPR to avoid consuming replay budget on a control message.
    if event_type == "AGENT_SHUTDOWN":
        try:
            import redis as redis_lib
            from app.core.config import settings as _settings
            r = redis_lib.from_url(_settings.REDIS_URL)
            r.setex(f"agent_offline:{user_id}", 86400, "graceful")
            logger.info("AGENT_SHUTDOWN received for user %s — marked gracefully offline", user_id)
        except Exception as _e:
            logger.warning("Could not set agent_offline key: %s", _e)
        return {}

    db: Session = SessionLocal()
    try:
        # Phase 3: EPR idempotency — claim before any pipeline work
        if _event_id:
            worker_id = f"worker-{os.getpid()}"
            try:
                claimed, _claim_token, skip_reason = _claim_epr(db, _event_id, worker_id)
                db.commit()
            except IntegrityError:
                # Concurrent first-claim race: another worker won the unique INSERT.
                # This is a valid duplicate — skip, do not process.
                db.rollback()
                claimed = False
                _claim_token = None
                skip_reason = "duplicate"
            except ProgrammingError as pg_err:
                # EPR table doesn't exist. This deployment requires EPR — do not
                # silently process without protection. Raise to surface the issue.
                logger.error("EPR table missing for event_id=%s: %s", _event_id, pg_err)
                db.rollback()
                raise
            if not claimed:
                if skip_reason == "exhausted":
                    # F4: first exhaustion transition — log at WARNING and write one audit entry.
                    logger.warning(
                        "EPR EXHAUSTED: event_id=%s reached max %d attempts — event permanently abandoned",
                        _event_id, _EPR_MAX_ATTEMPTS,
                    )
                    try:
                        from app.services.audit_service import write_audit
                        write_audit(
                            db,
                            actor=f"system:pipeline_worker:{os.getpid()}",
                            action="EVENT_PIPELINE_EXHAUSTED",
                            entity_type="EVENT",
                            entity_id=0,
                            detail={
                                "event_id": _event_id,
                                "max_attempts": _EPR_MAX_ATTEMPTS,
                                "user_id": user_id,
                            },
                        )
                    except Exception as _audit_err:
                        logger.warning("Exhaustion audit write failed: %s", _audit_err)
                    return {"status": "exhausted", "event_id": _event_id}
                elif skip_reason == "exhausted_prior":
                    # F4: event was already exhausted in a prior run — skip quietly,
                    # no duplicate audit entry.
                    logger.info(
                        "EPR: event_id=%s skip (exhausted_prior — already permanently abandoned)",
                        _event_id,
                    )
                    return {"status": "exhausted", "event_id": _event_id}
                else:
                    logger.info(
                        "EPR: event_id=%s skip (%s)", _event_id, skip_reason or "duplicate"
                    )
                    return {"status": "duplicate_skipped", "event_id": _event_id}

        features = event_data.get("features", {})
        hostname = str(
            event_data.get("metadata", {}).get("host", "")
            or event_data.get("detail", {}).get("host_pc", "")
            or event_data.get("device_id", "")
        )

        # Update heartbeat on every event — agent is alive
        try:
            from app.services.heartbeat_monitor import update_heartbeat
            if user_id and user_id != "ANONYMOUS":
                update_heartbeat(int(user_id))
        except Exception:
            pass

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
        # F3: event_id uniqueness — if another worker already committed a RiskScore for
        # this event_id (IntegrityError on the partial index), fetch and reuse that row.
        from app.services.risk_engine import get_current_weights
        w = get_current_weights()
        risk_record = RiskScore(
            user_id=user_id,
            event_id=_event_id if _event_id else None,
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
        try:
            db.commit()
            db.refresh(risk_record)
        except IntegrityError:
            db.rollback()
            existing = db.execute(
                text("SELECT id FROM risk_scores WHERE event_id = :eid"),
                {"eid": _event_id},
            ).first()
            if existing:
                risk_record = db.get(RiskScore, existing.id)
                logger.info(
                    "RiskScore duplicate for event_id=%s — reusing existing id=%d",
                    _event_id, risk_record.id,
                )
            else:
                raise

        # Save individual model scores to AnomalyScore for timeline chart
        # F3: event_id uniqueness — catch IntegrityError specifically (duplicate from stale worker);
        # unrelated errors propagate to the outer handler so they are not silently absorbed.
        try:
            anomaly_record = AnomalyScore(
                user_id=user_id,
                event_id=_event_id if _event_id else None,
                if_score=if_score,
                lstm_score=lstm_score,
                signal_a=signal_a,
            )
            db.add(anomaly_record)
            db.commit()
        except IntegrityError:
            db.rollback()
            logger.info(
                "AnomalyScore duplicate for event_id=%s — first worker's record persists",
                _event_id,
            )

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
                try:
                    db.commit()
                    explanation_saved = True
                    logger.info(
                        f"Generated M5 explanation and MITRE mapping for user {user_id} "
                        f"(Score: {display_score})"
                    )
                except IntegrityError:
                    # F3: duplicate risk_score_id from stale worker reusing existing RiskScore.
                    db.rollback()
                    logger.info(
                        "EventExplanation duplicate for risk_score_id=%s — first worker's record persists",
                        risk_record.id,
                    )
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

        # Step 10: EPR completion — EPR row lock → advisory lock → audit → single commit
        if _event_id:
            try:
                _complete_epr(
                    db, _event_id, _claim_token, user_id, int(risk_record.id),
                    display_score, risk_band, signal_a, signal_b, signal_c, signal_d,
                    explanation_saved,
                )
            except Exception as complete_err:
                logger.warning(
                    f"EPR completion failed for event_id={_event_id}: {complete_err}"
                )
                db.rollback()
                try:
                    _fail_epr(db, _event_id, _claim_token, str(complete_err))
                    db.commit()
                except Exception:
                    pass
        else:
            # Fallback for events that arrive without an event_id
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
                        "signals": {
                            "A": signal_a, "B": signal_b,
                            "C": signal_c, "D": signal_d,
                        },
                        "explanation_stored": explanation_saved,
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
        if _event_id:
            try:
                _fail_epr(db, _event_id, _claim_token, str(e))
                db.commit()
            except Exception:
                pass
        raise e
    finally:
        db.close()


def start_consumer(
    queue_name: str = "raw_events",
    host: Optional[str] = None
):
    """
    Connects to RabbitMQ message broker, declares queue, and listens for streaming events.

    ACK/NACK policy:
    - ACK: message processed successfully (EPR marked complete).
    - NACK requeue=False: processing failed; EPR marked failed.
      Requeue is intentionally disabled to prevent unbounded immediate retry loops
      on poison messages. Recovery is handled by the EPR scheduler job
      (_recover_failed_epr_events in scheduler.py), which re-publishes eligible
      failed events after a backoff interval.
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
            # requeue=False: recovery is via EPR scheduler, not immediate requeue.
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
            logger.info(
                f"Pipeline Worker listening on RabbitMQ queue '{queue_name}' "
                f"at {rabbitmq_host}:{rabbitmq_port}..."
            )
            delay = 2
            channel.start_consuming()
        except KeyboardInterrupt:
            break
        except Exception as mq_err:
            logger.error(
                f"RabbitMQ consumer connection failure: {mq_err}. Retrying in {delay}s"
            )
            time.sleep(delay)
            delay = min(delay * 2, 60)


if __name__ == "__main__":
    start_consumer()
