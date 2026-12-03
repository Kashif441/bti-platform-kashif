import logging
from datetime import datetime, timedelta
from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI
from sqlalchemy import or_, text
from app.core.database import SessionLocal
from app.services.baseline_service import recompute_baseline
from app.services.alert_escalation_worker import check_and_escalate_alerts

logger = logging.getLogger(__name__)

_OUTBOX_RETRY_INTERVAL_SECONDS = 30
_OUTBOX_MAX_ATTEMPTS = 5

# Phase 3 EPR recovery - must match pipeline_worker._EPR_MAX_ATTEMPTS
_EPR_RECOVERY_INTERVAL_SECONDS = 60
_EPR_MAX_ATTEMPTS = 2
# F1: Recovery dispatch lease duration. Scheduler sets recovery_lease_expires_at =
# now + _EPR_DISPATCH_LEASE_SECONDS BEFORE calling publish_event(), committing the
# lease before any network I/O. The lease prevents re-dispatch for 120s even if the
# scheduler fires again before the consumer processes the event. After the lease
# expires, the event is eligible for re-dispatch if the consumer still hasn't
# processed it (EPR still not 'complete'). Crash between commit and publish:
# lease expires → next run re-dispatches. Consumer-side _claim_epr handles duplicates.
_EPR_DISPATCH_LEASE_SECONDS = 120


def retry_pending_outbox() -> None:
    """
    Scheduler job: find raw_events_outbox rows in state='pending' that are
    due for retry and attempt to publish them.  Bounded at MAX_ATTEMPTS;
    rows that exhaust retries are marked 'failed' and logged for operator review.
    """
    from app.models.outbox import RawEventsOutbox
    from app.core.rabbitmq import publish_event

    db = SessionLocal()
    try:
        cutoff = datetime.utcnow() - timedelta(seconds=_OUTBOX_RETRY_INTERVAL_SECONDS)
        rows = (
            db.query(RawEventsOutbox)
            .filter(
                RawEventsOutbox.state == "pending",
                RawEventsOutbox.attempt_count < _OUTBOX_MAX_ATTEMPTS,
                or_(
                    RawEventsOutbox.last_attempt_at == None,  # noqa: E711
                    RawEventsOutbox.last_attempt_at < cutoff,
                ),
            )
            .limit(100)
            .all()
        )

        for row in rows:
            published = publish_event(row.payload, row.queue_name)
            row.attempt_count += 1
            row.last_attempt_at = datetime.utcnow()
            if published:
                row.state = "published"
            elif row.attempt_count >= _OUTBOX_MAX_ATTEMPTS:
                row.state = "failed"
                row.error = (
                    f"Max {_OUTBOX_MAX_ATTEMPTS} attempts reached; "
                    f"operator manual retry required (event_id={row.event_id})"
                )
                logger.error(
                    "[OutboxRetry] EXHAUSTED retries for outbox id=%s event_id=%s user=%s",
                    row.id, row.event_id, row.user_id,
                )

        if rows:
            db.commit()
            logger.info("[OutboxRetry] Processed %d pending rows", len(rows))
    except Exception as exc:
        db.rollback()
        logger.error("[OutboxRetry] Scheduler job failed: %s", exc)
    finally:
        db.close()

def _recover_failed_epr_events() -> None:
    """
    Phase 3 EPR recovery scheduler job - durable two-phase dispatch protocol (F1).

    Phase 1 (DB-only, no network I/O):
      - SELECT eligible rows FOR UPDATE SKIP LOCKED (failed/expired-lease, no active
        recovery lease). Active recovery lease = recovery_lease_expires_at > now.
      - Collect outbox payloads for those rows.
      - For rows with no outbox: stage UPDATE to 'failed' (dead).
      - For rows with an outbox: stage UPDATE to set recovery_lease_expires_at =
        now + _EPR_DISPATCH_LEASE_SECONDS (120s). This is committed BEFORE any
        network I/O, releasing row locks before publish_event() is called.
      - COMMIT - row locks released here.

    Phase 2 (network I/O, no DB locks held):
      - For each eligible row, call publish_event().
      - publish_event() now uses publisher confirms (F5), so True means broker-acked.
      - If publish fails: recovery lease protects against immediate re-dispatch.
        After 120s the lease expires and the next scheduler run re-dispatches.

    Crash safety:
      - Crash before Phase 1 commit: recovery_lease_expires_at not set; next run
        retries normally.
      - Crash after Phase 1 commit, before publish: recovery_lease_expires_at set.
        After 120s the lease expires; next run re-dispatches. If consumer received
        nothing, it re-processes. If consumer already processed: EPR is 'complete'
        and the scheduler query excludes it.
      - Duplicate broker delivery: _claim_epr's FOR UPDATE + status checks ensure
        at-most-one successful replay claim regardless of duplicate messages.
    """
    from app.core.rabbitmq import publish_event
    from app.models.outbox import RawEventsOutbox

    db = SessionLocal()
    try:
        now = datetime.utcnow()
        dispatch_lease_exp = now + timedelta(seconds=_EPR_DISPATCH_LEASE_SECONDS)

        # Phase 1a: SELECT eligible rows.
        # Eligible = (failed with attempts remaining OR expired-lease claimed)
        #            AND no active recovery dispatch lease.
        rows = db.execute(
            text("""
                SELECT event_id, attempt_count, status
                FROM event_processing_records
                WHERE (
                    (status = 'failed' AND attempt_count < :max_attempts)
                    OR (status = 'claimed' AND lease_expires_at < :now)
                )
                AND (recovery_lease_expires_at IS NULL OR recovery_lease_expires_at < :now)
                ORDER BY claimed_at ASC
                LIMIT 50
                FOR UPDATE SKIP LOCKED
            """),
            {"max_attempts": _EPR_MAX_ATTEMPTS, "now": now},
        ).fetchall()

        if not rows:
            db.close()
            return

        # Phase 1b: collect payloads and stage DB updates (all within the locked transaction).
        dispatch_items = []  # (event_id, payload, queue_name) for rows with payloads
        dead_count = 0

        for row in rows:
            outbox = (
                db.query(RawEventsOutbox)
                .filter(RawEventsOutbox.event_id == row.event_id)
                .first()
            )

            if outbox is None:
                db.execute(
                    text("""
                        UPDATE event_processing_records
                        SET status = 'failed',
                            error  = 'recovery: event data not found in outbox'
                        WHERE event_id = :eid
                    """),
                    {"eid": row.event_id},
                )
                dead_count += 1
                logger.warning(
                    "[EPR Recovery] No outbox payload for event_id=%s - marking dead",
                    row.event_id,
                )
                continue

            # Set recovery lease BEFORE commit - durable dispatch marker.
            # Row lock is held until the commit below, then released.
            db.execute(
                text("""
                    UPDATE event_processing_records
                    SET recovery_lease_expires_at = :exp
                    WHERE event_id = :eid
                """),
                {"eid": row.event_id, "exp": dispatch_lease_exp},
            )
            dispatch_items.append((row.event_id, outbox.payload, outbox.queue_name or "raw_events"))

        # Phase 1 commit - persists recovery leases and dead-row updates.
        # Row locks are released here, BEFORE any network I/O.
        db.commit()

    except Exception as exc:
        db.rollback()
        logger.error("[EPR Recovery] DB phase failed: %s", exc)
        db.close()
        return

    # Phase 2: publish to RabbitMQ - no DB locks held.
    # F1: try/finally ensures db is closed even if logger or publish raises unexpectedly.
    recovered = 0
    failed_publish = 0
    try:
        for event_id, payload, queue in dispatch_items:
            published = publish_event(payload, queue)
            if published:
                recovered += 1
                logger.info(
                    "[EPR Recovery] Re-published event_id=%s → queue=%s (lease=%ds)",
                    event_id, queue, _EPR_DISPATCH_LEASE_SECONDS,
                )
            else:
                failed_publish += 1
                logger.warning(
                    "[EPR Recovery] Publish failed for event_id=%s; "
                    "recovery lease active for up to %ds before next attempt",
                    event_id, _EPR_DISPATCH_LEASE_SECONDS,
                )

        logger.info(
            "[EPR Recovery] Processed %d rows: %d published, %d dead, %d publish-failures",
            len(rows), recovered, dead_count, failed_publish,
        )
    finally:
        db.close()


def _nightly_baseline_recompute() -> None:
    logger.info("[Scheduler] Nightly baseline recompute started at %s", datetime.utcnow())
    db = SessionLocal()
    try:
        from sqlalchemy import text
        result = db.execute(
            text("SELECT DISTINCT user_id FROM normalized_events WHERE timestamp >= NOW() - INTERVAL '30 days'")
        )
        user_ids = [row[0] for row in result.fetchall()]
        for uid in user_ids:
            try:
                recompute_baseline(db, uid)
            except Exception as exc:
                db.rollback()
                logger.error("[Scheduler] Failed for %s: %s", uid, exc)
    finally:
        db.close()

def start_scheduler(app: FastAPI) -> BackgroundScheduler:
    scheduler = BackgroundScheduler(timezone="UTC")
    # Nightly 00:00 UTC job
    scheduler.add_job(
        _nightly_baseline_recompute,
        trigger="cron",
        hour=0,
        minute=0,
        id="nightly_baseline_recompute",
        replace_existing=True,
    )
    # SLA 60s Escalation Job
    scheduler.add_job(
        check_and_escalate_alerts,
        trigger="interval",
        seconds=60,
        id="alert_sla_escalation",
        replace_existing=True,
    )
    # Phase 2 - Outbox retry: re-publishes failed RabbitMQ messages every 30s
    scheduler.add_job(
        retry_pending_outbox,
        trigger="interval",
        seconds=_OUTBOX_RETRY_INTERVAL_SECONDS,
        id="raw_events_outbox_retry",
        replace_existing=True,
    )
    # Phase 3 - EPR recovery: re-publishes failed/expired-lease events every 60s
    scheduler.add_job(
        _recover_failed_epr_events,
        trigger="interval",
        seconds=_EPR_RECOVERY_INTERVAL_SECONDS,
        id="epr_recovery",
        replace_existing=True,
    )
    scheduler.start()
    app.state.scheduler = scheduler
    logger.info("[Scheduler] APScheduler started. Next nightly baseline run: %s", scheduler.get_job("nightly_baseline_recompute").next_run_time)
    logger.info("[Scheduler] Alert SLA escalation job registered (every 60s).")
    logger.info("[Scheduler] Outbox retry job registered (every %ds, max %d attempts).", _OUTBOX_RETRY_INTERVAL_SECONDS, _OUTBOX_MAX_ATTEMPTS)
    logger.info("[Scheduler] EPR recovery job registered (every %ds, max %d attempts).", _EPR_RECOVERY_INTERVAL_SECONDS, _EPR_MAX_ATTEMPTS)
    return scheduler

def stop_scheduler(scheduler: BackgroundScheduler) -> None:
    if scheduler and scheduler.running:
        scheduler.shutdown(wait=False)
        logger.info("[Scheduler] APScheduler shut down.")
