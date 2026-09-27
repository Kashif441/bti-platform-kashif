"""
Dummy data generator for Module 6 (Smart Alert Hub) and Module 7 (Audit & Compliance).

Run from the backend/ folder (database must be migrated first: `alembic upgrade head`):

    python -m app.data.seed_m6_m7_dummy

Safe to re-run: seeded users/risk scores/alerts are replaced. audit_log is immutable, so the
20 seed audit events are only inserted once (pass --force-audit to append another batch).

Seeds:
  * 5 users (Finance, HR, Development) - emails end in @bti-seed.local
  * risk scores with R = 0.15, 0.82, 0.95 (= 15 / 82 / 95 on the 0-100 alert scale) + SHAP text
  * 3 alerts: critical UNACKNOWLEDGED sent 12 min ago (escalation test), high ACKNOWLEDGED, medium
  * 20 audit_log events (logins, baseline resets, alert dispatches, acknowledgments, ...)
"""
import argparse
import math
import sys
from datetime import datetime, timedelta, timezone

from app.core.database import SessionLocal
from app.models.alert import Alert, AlertChannelLog
from app.models.audit import AuditLog
from app.models.risk import RiskScore
from app.models.user import Department, User, UserRole
from app.services.audit_service import write_audit

SEED_DOMAIN = "@bti-seed.local"
PLACEHOLDER_HASH = "!seeded-account-not-loginable"

USERS = [
    ("Bilal Ahmed", "bilal", "Finance", UserRole.manager),
    ("Ayesha Khan", "ayesha", "Finance", UserRole.analyst),
    ("Sara Malik", "sara", "HR", UserRole.analyst),
    ("Zara Hussain", "zara", "Development", UserRole.analyst),
    ("Omar Farooq", "omar", "Development", UserRole.team_lead),
]

SHAP_TEXT = {
    "low": "Normal working-hours activity, no significant deviation",
    "high": "Off-hours login +35%, Bulk file download +41%",
    "critical": "Off-hours login +35%, Bulk file download +41%, New device +18%",
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _clean_previous(db) -> None:
    ids = [str(u.id) for u in db.query(User).filter(User.email.like(f"%{SEED_DOMAIN}")).all()]
    if not ids:
        return
    for alert in db.query(Alert).filter(Alert.user_id.in_(ids)).all():
        db.delete(alert)  # cascades to alert_channel_log
    db.flush()
    db.query(RiskScore).filter(RiskScore.user_id.in_(ids)).delete(synchronize_session=False)
    db.flush()


def _seed_users(db) -> dict:
    users = {}
    for full_name, handle, dept_name, role in USERS:
        dept = db.query(Department).filter(Department.name == dept_name).first()
        if dept is None:
            dept = Department(name=dept_name)
            db.add(dept)
            db.flush()
        email = f"{handle}{SEED_DOMAIN}"
        user = db.query(User).filter(User.email == email).first()
        if user is None:
            user = User(full_name=full_name, email=email, hashed_password=PLACEHOLDER_HASH,
                        department_id=dept.id, role=role)
            db.add(user)
            db.flush()
        users[handle] = user
    return users


def _risk(db, user: User, r: float, band: str, minutes_ago: int) -> RiskScore:
    row = RiskScore(
        user_id=str(user.id), signal_a=min(1.0, r + 0.02), signal_b=min(1.0, r), signal_c=0.4 if r > 0.5 else 0.0,
        signal_d=1.0 if r > 0.8 else 0.4, raw_score_r=r, risk_band=band,
        context_snapshot={"is_after_hours_access": r > 0.5, "is_privileged_user": False},
        computed_at=(_now() - timedelta(minutes=minutes_ago)).replace(tzinfo=None),
    )
    db.add(row)
    db.flush()
    return row


def _alert(db, user: User, risk: RiskScore, severity: str, sent_minutes_ago: int, explanation: str,
           shap: dict, ack_by: User = None, ack_note: str = None) -> Alert:
    sent = _now() - timedelta(minutes=sent_minutes_ago)
    p = round(1 / (1 + math.exp(-10 * (risk.raw_score_r - 0.5))), 2)  # M4.2 sigmoid (scale 10, shift 0.5)
    alert = Alert(
        risk_score_id=risk.id, channel="email", sent_at=sent, user_id=str(user.id),
        department=user.department.name if user.department else None,
        risk_percent=round(risk.raw_score_r * 100, 2), probability_p=p, severity=severity,
        explanation=explanation, shap_values=shap,
    )
    if ack_by is not None:
        alert.acknowledged_at = sent + timedelta(minutes=4)
        alert.acknowledged_by = ack_by.id
        alert.acknowledgment_note = ack_note
    db.add(alert)
    db.flush()
    db.add(AlertChannelLog(alert_id=alert.id, channel="email", trigger="threshold", status="sent",
                           recipient="security-admin@example.com", created_at=sent))
    return alert


def _seed_alerts(db, users: dict) -> list:
    r_low = _risk(db, users["sara"], 0.15, "LOW", 300)
    r_med = _risk(db, users["ayesha"], 0.65, "HIGH", 45)
    r_high = _risk(db, users["omar"], 0.82, "CRITICAL", 130)
    r_crit = _risk(db, users["zara"], 0.95, "CRITICAL", 13)
    _ = r_low  # a low score never raises an alert - kept so the risk table has R=15 data

    a_crit = _alert(db, users["zara"], r_crit, "critical", 12, SHAP_TEXT["critical"],
                    {"off_hours_login": 0.35, "bulk_file_download": 0.41, "new_device": 0.18})
    a_high = _alert(db, users["omar"], r_high, "high", 125, SHAP_TEXT["high"],
                    {"off_hours_login": 0.35, "bulk_file_download": 0.41},
                    ack_by=users["bilal"], ack_note="Confirmed with Omar - legitimate release-night deploy.")
    a_med = _alert(db, users["ayesha"], r_med, "medium", 40, "Unusual file access volume +22%, After-hours activity +12%",
                   {"file_access_volume": 0.22, "after_hours": 0.12})
    db.commit()
    return [a_crit, a_high, a_med]


def _seed_audit(db, users: dict, alerts: list) -> int:
    a_crit, a_high, a_med = alerts
    now = _now()

    def at(minutes_ago: int) -> datetime:
        return now - timedelta(minutes=minutes_ago)

    seed = {"seed": True}
    events = [
        # (minutes ago, actor, action, entity_type, entity_id, detail)
        (1440, "user:bilal@bti-seed.local", "login", "user", users["bilal"].id, {"ip": "10.0.0.11"}),
        (1435, "user:ayesha@bti-seed.local", "login", "user", users["ayesha"].id, {"ip": "10.0.0.12"}),
        (1430, "user:sara@bti-seed.local", "login", "user", users["sara"].id, {"ip": "10.0.0.13"}),
        (1300, "user:omar@bti-seed.local", "login", "user", users["omar"].id, {"ip": "10.0.0.15"}),
        (1200, "user:zara@bti-seed.local", "login", "user", users["zara"].id, {"ip": "10.0.0.14"}),
        (1000, "user:bilal@bti-seed.local", "baseline_reset", "user", users["ayesha"].id,
         {"reason": "Promoted to Finance Lead, role changed"}),
        (990, "user:bilal@bti-seed.local", "baseline_reset", "user", users["sara"].id,
         {"reason": "Transferred from Payroll to HR"}),
        (980, "system:baseline_engine", "baseline_reset", "user", users["omar"].id,
         {"reason": "Cold start after role change"}),
        (700, "system:isolation_forest", "flagged", "user", users["omar"].id, {"risk_score": 0.61}),
        (600, "system:risk_engine", "weights_updated", "risk_weights", "default",
         {"alpha": 0.40, "beta": 0.35, "gamma": 0.15, "delta": 0.10}),
        (300, "user:omar@bti-seed.local", "login", "user", users["omar"].id, {"ip": "203.0.113.9", "off_hours": True}),
        (135, "system:isolation_forest", "flagged", "user", users["omar"].id, {"risk_score": 0.82}),
        (130, "system:alert_dispatcher", "alert_dispatched", "alert", a_high.id,
         {"channel": "email", "delivery_status": "sent", "risk_percent": 82.0}),
        (126, "user:bilal@bti-seed.local", "acknowledged", "alert", a_high.id,
         {"note": "Confirmed with Omar - legitimate release-night deploy."}),
        (50, "system:isolation_forest", "flagged", "user", users["ayesha"].id, {"risk_score": 0.65}),
        (45, "system:alert_dispatcher", "alert_dispatched", "alert", a_med.id,
         {"channel": "email", "delivery_status": "sent", "risk_percent": 65.0}),
        (20, "user:zara@bti-seed.local", "login", "user", users["zara"].id, {"ip": "198.51.100.7", "new_device": True}),
        (14, "system:isolation_forest", "flagged", "user", users["zara"].id, {"risk_score": 0.95}),
        (12, "system:alert_dispatcher", "alert_dispatched", "alert", a_crit.id,
         {"channel": "email", "delivery_status": "sent", "risk_percent": 95.0}),
        (3, "user:bilal@bti-seed.local", "audit_export", "audit_log", "csv",
         {"format": "csv", "rows": 17}),
    ]
    assert len(events) == 20
    for minutes_ago, actor, action, etype, eid, detail in events:
        write_audit(db, actor, action, etype, eid, {**detail, **seed}, created_at=at(minutes_ago))
    return len(events)


def _audit_already_seeded(db) -> bool:
    recent = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(1000).all()
    return any(isinstance(r.detail, dict) and r.detail.get("seed") for r in recent)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Seed dummy data for M6 (alerts) and M7 (audit log)")
    parser.add_argument("--force-audit", action="store_true", help="insert 20 more audit rows even if already seeded")
    args = parser.parse_args(argv)

    db = SessionLocal()
    try:
        _clean_previous(db)
        users = _seed_users(db)
        db.commit()
        alerts = _seed_alerts(db, users)
        print(f"[seed] users: {len(users)}  alerts: {len(alerts)} (critical alert sent 12 min ago, unacknowledged)")

        if _audit_already_seeded(db) and not args.force_audit:
            print("[seed] audit_log already contains seed events - skipped (table is immutable). Use --force-audit to add more.")
        else:
            print(f"[seed] audit events inserted: {_seed_audit(db, users, alerts)}")
        print("[seed] done. Escalation worker will Slack-escalate the 12-minute-old critical alert.")
        return 0
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        print(f"[seed] FAILED: {type(exc).__name__}: {exc}", file=sys.stderr)
        print("[seed] Did you run `alembic upgrade head` and is PostgreSQL reachable (see .env)?", file=sys.stderr)
        return 1
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
