import time
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy.orm import Session
from app.core.database import SessionLocal
from app.models.user import User
from app.services.baseline_service import compute_baseline_for_user

def run_nightly_recompute():
    print("Starting nightly baseline recomputation...")
    db: Session = SessionLocal()
    try:
        users = db.query(User).all()
        for user in users:
            try:
                compute_baseline_for_user(db, str(user.id))
                print(f"Recomputed baseline for user {user.id}")
            except Exception as e:
                print(f"Failed to recompute baseline for user {user.id}: {e}")
                db.rollback()
    finally:
        db.close()
    print("Nightly baseline recomputation completed.")

from app.services.alert_escalation_worker import check_and_escalate_alerts

from app.services.auto_suspension_worker import check_and_apply_auto_suspensions

def start_scheduler():
    scheduler = BackgroundScheduler()
    # Schedule to run at 00:00 UTC daily
    trigger = CronTrigger(hour=0, minute=0, timezone='UTC')
    scheduler.add_job(run_nightly_recompute, trigger=trigger)
    
    # Alert SLA escalation job (every 60s)
    scheduler.add_job(
        check_and_escalate_alerts,
        trigger="interval",
        seconds=60,
        id="alert_sla_escalation",
        replace_existing=True,
    )
    
    # Auto-suspension checker for CRITICAL incidents past SLA
    scheduler.add_job(
        check_and_apply_auto_suspensions,
        trigger="interval",
        seconds=60,
        id="auto_suspension_checker",
        replace_existing=True,
    )
    
    print("[Scheduler] Alert SLA escalation and Auto-suspension jobs registered (every 60s).")
    
    scheduler.start()
    
    try:
        while True:
            time.sleep(2)
    except (KeyboardInterrupt, SystemExit):
        scheduler.shutdown()

if __name__ == "__main__":
    start_scheduler()
