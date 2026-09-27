"""
M6 - Alert escalation worker.

Runs every 60 seconds and sends a Slack escalation for every alert where
    acknowledged_at IS NULL AND sent_at < now() - 10 minutes
Run it as its own process:

    cd backend
    python -m app.workers.alert_escalation_worker

(docker-compose already starts it as the `scheduler` service.)
"""
import logging

from apscheduler.schedulers.blocking import BlockingScheduler

from app.core.database import SessionLocal
from app.services.alert_dispatcher import escalate_overdue_alerts

logger = logging.getLogger("bti.alerts.worker")

CHECK_INTERVAL_SECONDS = 60


def run_escalation_check() -> int:
    """One pass of the escalation check. Returns the number of alerts escalated."""
    db = SessionLocal()
    try:
        escalated = escalate_overdue_alerts(db)
        if escalated:
            logger.info("Escalated %d alert(s): %s", len(escalated), [a.id for a in escalated])
        return len(escalated)
    except Exception:  # noqa: BLE001 - keep the scheduler alive
        logger.exception("Escalation check failed")
        db.rollback()
        return 0
    finally:
        db.close()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    scheduler = BlockingScheduler(timezone="UTC")
    scheduler.add_job(
        run_escalation_check,
        "interval",
        seconds=CHECK_INTERVAL_SECONDS,
        id="alert_escalation",
        max_instances=1,
        coalesce=True,
    )
    logger.info("Alert escalation worker started (every %ss)", CHECK_INTERVAL_SECONDS)
    run_escalation_check()  # do not wait a full minute for the first pass
    try:
        scheduler.start()
    except (KeyboardInterrupt, SystemExit):
        logger.info("Alert escalation worker stopped")


if __name__ == "__main__":
    main()
