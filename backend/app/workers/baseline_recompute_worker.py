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

def start_scheduler():
    scheduler = BackgroundScheduler()
    # Schedule to run at 00:00 UTC daily
    trigger = CronTrigger(hour=0, minute=0, timezone='UTC')
    scheduler.add_job(run_nightly_recompute, trigger=trigger)
    scheduler.start()
    
    try:
        while True:
            time.sleep(2)
    except (KeyboardInterrupt, SystemExit):
        scheduler.shutdown()

if __name__ == "__main__":
    start_scheduler()
