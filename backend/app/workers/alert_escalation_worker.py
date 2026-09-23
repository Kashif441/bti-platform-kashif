"""
app/workers/alert_escalation_worker.py
Standalone entry point for the bti_scheduler Docker container.
Runs alert SLA escalation + auto-suspension checks every 60 seconds.
"""
import time
import logging

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("bti.scheduler")

INTERVAL_SECONDS = 60


def run():
    from app.services.alert_escalation_worker import check_and_escalate_alerts
    from app.services.auto_suspension_worker import check_and_apply_auto_suspensions

    logger.info("BTI Scheduler started — alert escalation + auto-suspension every %ds", INTERVAL_SECONDS)

    while True:
        try:
            check_and_escalate_alerts()
        except Exception as e:
            logger.error("Escalation check error: %s", e)

        try:
            check_and_apply_auto_suspensions()
        except Exception as e:
            logger.error("Auto-suspension check error: %s", e)

        time.sleep(INTERVAL_SECONDS)


if __name__ == "__main__":
    run()
