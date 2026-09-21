import logging
from datetime import datetime
from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI
from app.core.database import SessionLocal
from app.services.baseline_service import BaselineService
from app.services.alert_escalation_worker import check_and_escalate_alerts

logger = logging.getLogger(__name__)

def _nightly_baseline_recompute() -> None:
    logger.info("[Scheduler] Nightly baseline recompute started at %s", datetime.utcnow())
    db = SessionLocal()
    try:
        from sqlalchemy import text
        result = db.execute(
            text("SELECT DISTINCT user_id FROM normalized_events WHERE event_time >= NOW() - INTERVAL '30 days'")
        )
        user_ids = [row[0] for row in result.fetchall()]
        svc = BaselineService(db)
        for uid in user_ids:
            try:
                svc.recompute_baseline(uid)
            except Exception as exc:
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
    scheduler.start()
    app.state.scheduler = scheduler
    logger.info("[Scheduler] APScheduler started. Next nightly baseline run: %s", scheduler.get_job("nightly_baseline_recompute").next_run_time)
    logger.info("[Scheduler] Alert SLA escalation job registered (every 60s).")
    return scheduler

def stop_scheduler(scheduler: BackgroundScheduler) -> None:
    if scheduler and scheduler.running:
        scheduler.shutdown(wait=False)
        logger.info("[Scheduler] APScheduler shut down.")
