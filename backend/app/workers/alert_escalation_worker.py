"""
app/workers/alert_escalation_worker.py
Standalone entry point for the bti_scheduler Docker container.
Runs every 60 seconds:
  1. Alert SLA escalation
  2. Auto-suspension on HIGH/CRITICAL (10-min window)
  3. Heartbeat monitoring
Weekly (Sunday 02:00 UTC):
  4. Automatic model retraining
"""
import time
import logging
from datetime import datetime, timezone

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("bti.scheduler")

INTERVAL_SECONDS    = 60
RETRAIN_DAY         = 6      # Sunday (0=Monday … 6=Sunday)
RETRAIN_HOUR        = 2      # 02:00 UTC
_last_retrain_date  = None   # tracks last auto-retrain date to prevent duplicate runs


def _should_retrain_today() -> bool:
    """Returns True once per Sunday at 02:xx UTC."""
    global _last_retrain_date
    now = datetime.now(timezone.utc)
    if now.weekday() != RETRAIN_DAY:
        return False
    if now.hour != RETRAIN_HOUR:
        return False
    today = now.date()
    if _last_retrain_date == today:
        return False
    return True


def _run_scheduled_retrain():
    global _last_retrain_date
    now = datetime.now(timezone.utc)
    _last_retrain_date = now.date()
    logger.info("Scheduled weekly retrain starting...")
    try:
        from app.services.retrain_service import run_retraining
        result = run_retraining(triggered_by="scheduler")
        logger.info(
            "Scheduled retrain complete - status=%s promoted=%s xgb=%.4f→%.4f",
            result.get("status"), result.get("promoted"),
            result.get("xgb_auroc_before") or 0,
            result.get("xgb_auroc_after")  or 0,
        )
    except Exception as e:
        logger.error("Scheduled retrain failed: %s", e)


def run():
    from app.services.alert_escalation_worker import check_and_escalate_alerts
    from app.services.auto_suspension_worker import check_and_apply_auto_suspensions
    from app.services.heartbeat_monitor import check_heartbeats

    logger.info(
        "BTI Scheduler started - escalation + auto-suspension + heartbeat every %ds | "
        "weekly retrain every Sunday 02:00 UTC",
        INTERVAL_SECONDS,
    )

    while True:
        try:
            check_and_escalate_alerts()
        except Exception as e:
            logger.error("Escalation check error: %s", e)

        try:
            check_and_apply_auto_suspensions()
        except Exception as e:
            logger.error("Auto-suspension check error: %s", e)

        try:
            check_heartbeats()
        except Exception as e:
            logger.error("Heartbeat monitor error: %s", e)

        if _should_retrain_today():
            _run_scheduled_retrain()

        time.sleep(INTERVAL_SECONDS)


if __name__ == "__main__":
    run()
