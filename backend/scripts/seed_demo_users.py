"""
seed_demo_users.py
FYP Demo Seeder — creates 15 realistic users with 7 days of activity data.

Personas:
  10 normal employees  → LOW risk
   3 suspicious users  → MEDIUM/HIGH risk (unusual patterns)
   2 insider threats   → HIGH/CRITICAL (exfiltration behaviour)

Run:
    python seed_demo_users.py
    python seed_demo_users.py --wipe   (clear demo data first)
"""
import sys
import random
import argparse
from pathlib import Path
from datetime import datetime, timedelta, timezone

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models.user import User, Department, UserRole
from app.models.event import NormalizedEvent
from app.models.anomaly import AnomalyScore
from app.models.risk import RiskScore
from app.models.alert import Alert, AlertStatus
from app.services.risk_engine import sigmoid_transform, to_display_score, classify_band

rng = random.Random(42)  # deterministic seed for reproducibility

# ─── Persona definitions ──────────────────────────────────────────────────────

PERSONAS = [
    # Normal employees
    {"user_id": "alice_chen",    "name": "Alice Chen",      "email": "alice.chen@bti.local",    "dept": "Engineering",  "profile": "normal",    "base_raw": 0.12},
    {"user_id": "bob_patel",     "name": "Bob Patel",       "email": "bob.patel@bti.local",     "dept": "Engineering",  "profile": "normal",    "base_raw": 0.08},
    {"user_id": "carol_james",   "name": "Carol James",     "email": "carol.james@bti.local",   "dept": "HR",           "profile": "normal",    "base_raw": 0.15},
    {"user_id": "david_kim",     "name": "David Kim",       "email": "david.kim@bti.local",     "dept": "Finance",      "profile": "normal",    "base_raw": 0.10},
    {"user_id": "emily_ross",    "name": "Emily Ross",      "email": "emily.ross@bti.local",    "dept": "Marketing",    "profile": "normal",    "base_raw": 0.09},
    {"user_id": "frank_liu",     "name": "Frank Liu",       "email": "frank.liu@bti.local",     "dept": "Engineering",  "profile": "normal",    "base_raw": 0.11},
    {"user_id": "grace_omar",    "name": "Grace Omar",      "email": "grace.omar@bti.local",    "dept": "Operations",   "profile": "normal",    "base_raw": 0.13},
    {"user_id": "henry_bell",    "name": "Henry Bell",      "email": "henry.bell@bti.local",    "dept": "Finance",      "profile": "normal",    "base_raw": 0.07},
    {"user_id": "irene_khan",    "name": "Irene Khan",      "email": "irene.khan@bti.local",    "dept": "Operations",   "profile": "normal",    "base_raw": 0.14},
    {"user_id": "james_wu",      "name": "James Wu",        "email": "james.wu@bti.local",      "dept": "Marketing",    "profile": "normal",    "base_raw": 0.10},
    # Suspicious
    {"user_id": "karen_fox",     "name": "Karen Fox",       "email": "karen.fox@bti.local",     "dept": "Engineering",  "profile": "suspicious", "base_raw": 0.52},
    {"user_id": "leo_mason",     "name": "Leo Mason",       "email": "leo.mason@bti.local",     "dept": "Finance",      "profile": "suspicious", "base_raw": 0.61},
    {"user_id": "mia_torres",    "name": "Mia Torres",      "email": "mia.torres@bti.local",    "dept": "HR",           "profile": "suspicious", "base_raw": 0.58},
    # Insider threats
    {"user_id": "nathan_grey",   "name": "Nathan Grey",     "email": "nathan.grey@bti.local",   "dept": "Engineering",  "profile": "threat",    "base_raw": 0.85},
    {"user_id": "olivia_stone",  "name": "Olivia Stone",    "email": "olivia.stone@bti.local",  "dept": "Finance",      "profile": "threat",    "base_raw": 0.91},
]

DEPT_NAMES = ["Engineering", "Finance", "HR", "Marketing", "Operations"]

EVENT_POOLS = {
    "normal": [
        ("user_logon",    "LOGON",   None,            0),
        ("user_logoff",   "LOGOFF",  None,            0),
        ("http_activity", "HTTP",    "intranet.bti.local", 0),
        ("file_access",   "READ",    "C:/Documents/report.docx", 0),
    ],
    "suspicious": [
        ("user_logon",    "LOGON",   None,            0),
        ("http_activity", "HTTP",    "drive.google.com", 512),
        ("file_access",   "READ",    "C:/Finance/Q3_budget.xlsx", 0),
        ("file_copy",     "COPY",    "C:/Downloads/budget_copy.xlsx", 2048),
        ("email_activity","EMAIL",   None,            0),
        ("usb_device",    "USB",     "Sandisk USB",   0),
    ],
    "threat": [
        ("user_logon",    "LOGON",   None,            0),
        ("file_copy",     "COPY",    "C:/Confidential/salary_data.csv", 81920),
        ("file_copy",     "COPY",    "C:/IP/source_code.zip",          204800),
        ("http_activity", "HTTP",    "mega.nz",       1048576),
        ("usb_device",    "USB",     "Kingston DataTraveler", 0),
        ("email_activity","EMAIL",   "personal@gmail.com", 0),
        ("vpn_connection","VPN",     "vpn.external.io", 0),
    ],
}


def _event_count(profile: str, event_type: str, base: float) -> int:
    """Return how many events of this type to generate for a given profile per day."""
    if profile == "normal":
        counts = {"user_logon": (1,3), "user_logoff": (1,2), "http_activity": (3,8), "file_access": (2,5)}
        lo, hi = counts.get(event_type, (0, 0))
    elif profile == "suspicious":
        counts = {"user_logon": (1,4), "http_activity": (5,15), "file_access": (3,8),
                  "file_copy": (1,3), "email_activity": (1,3), "usb_device": (0,1)}
        lo, hi = counts.get(event_type, (0, 1))
    else:  # threat
        counts = {"user_logon": (2,5), "file_copy": (3,8), "http_activity": (8,20),
                  "usb_device": (1,3), "email_activity": (3,7), "vpn_connection": (1,3)}
        lo, hi = counts.get(event_type, (1, 3))
    return rng.randint(lo, hi)


def _risk_signals(profile: str, base: float, day: int, total_days: int) -> dict:
    """Generate signal values for a given day, with trend toward current day."""
    progress = day / max(total_days - 1, 1)  # 0.0 (oldest) → 1.0 (today)

    if profile == "normal":
        raw = base + rng.uniform(-0.04, 0.04)
    elif profile == "suspicious":
        # Gradually rising over the week
        raw = base * (0.70 + 0.30 * progress) + rng.uniform(-0.05, 0.05)
    else:
        # Sharp escalation in last 2 days
        if progress > 0.70:
            raw = base + rng.uniform(0.0, 0.08)
        else:
            raw = base * 0.60 + rng.uniform(-0.03, 0.03)

    raw = max(0.05, min(0.99, raw))

    if_score   = round(raw * rng.uniform(0.90, 1.0),  4)
    lstm_score = max(0.0, min(1.0, round(raw * rng.uniform(0.85, 1.05), 4)))
    signal_a   = round(0.9 * lstm_score + 0.1 * if_score, 4)
    signal_b   = round(rng.uniform(0.05, 0.25) if profile == "normal" else rng.uniform(0.2, 0.6), 4)
    signal_c   = round(rng.uniform(0.3, 0.6)   if profile == "normal" else rng.uniform(0.5, 0.9), 4)
    signal_d   = 1.0
    raw_r      = round(0.5*signal_a + 0.2*signal_b + 0.2*signal_c + 0.1*signal_d, 4)
    prob_p     = sigmoid_transform(raw_r)
    display    = to_display_score(prob_p)
    band       = classify_band(display)

    return dict(signal_a=signal_a, signal_b=signal_b, signal_c=signal_c,
                signal_d=signal_d, raw_r=raw_r, prob_p=prob_p, band=band)


# ─── Main seeder ──────────────────────────────────────────────────────────────

def seed(wipe: bool = False):
    db = SessionLocal()

    if wipe:
        print("Wiping existing demo data...")
        demo_ids = [p["user_id"] for p in PERSONAS]
        db.query(Alert).filter(Alert.user_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(RiskScore).filter(RiskScore.user_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(AnomalyScore).filter(AnomalyScore.user_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(NormalizedEvent).filter(NormalizedEvent.user_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(User).filter(User.email.like("%@bti.local")).delete(synchronize_session=False)
        db.commit()
        print("  Done. Re-seeding...\n")

    # Ensure departments exist
    dept_objs = {}
    for dname in DEPT_NAMES:
        d = db.query(Department).filter(Department.name == dname).first()
        if not d:
            d = Department(name=dname)
            db.add(d)
            db.flush()
        dept_objs[dname] = d

    # Create users
    print("Creating users...")
    user_objs = {}
    for p in PERSONAS:
        existing = db.query(User).filter(User.email == p["email"]).first()
        if existing:
            user_objs[p["user_id"]] = existing
            print(f"  [SKIP] {p['name']} already exists")
            continue
        u = User(
            full_name=p["name"],
            email=p["email"],
            hashed_password=hash_password("Demo@1234"),
            role=UserRole.employee,
            department_id=dept_objs[p["dept"]].id,
        )
        db.add(u)
        user_objs[p["user_id"]] = u
        tag = {"normal": "✓", "suspicious": "⚠", "threat": "✗"}[p["profile"]]
        print(f"  [{tag}] {p['name']} ({p['dept']}) — {p['profile']}")

    db.commit()

    # Seed 7 days of events + scores
    now = datetime.now(timezone.utc)
    total_days = 7
    print(f"\nSeeding {total_days} days of events and risk scores...")

    for day_idx in range(total_days):  # 0 = 6 days ago, 6 = today
        day_offset = total_days - 1 - day_idx
        day_ts = now - timedelta(days=day_offset)

        for p in PERSONAS:
            uid = p["user_id"]
            profile = p["profile"]
            base = p["base_raw"]

            # ── Events ──
            pool = EVENT_POOLS[profile]
            for (etype, atype, resource, bytes_tx) in pool:
                n = _event_count(profile, etype, base)
                for _ in range(n):
                    hour = rng.randint(0, 23) if profile == "threat" else rng.randint(8, 18)
                    minute = rng.randint(0, 59)
                    ts = day_ts.replace(hour=hour, minute=minute, second=rng.randint(0, 59), microsecond=0)
                    detail = {}
                    if etype == "email_activity":
                        detail = {
                            "emails_sent": rng.randint(1, 5 if profile != "threat" else 15),
                            "emails_after_hours": rng.randint(0, 1 if profile == "normal" else 4),
                            "avg_attachments": round(rng.uniform(0, 0.5 if profile == "normal" else 3.0), 2),
                        }
                    ev = NormalizedEvent(
                        user_id=uid,
                        event_type=etype,
                        action_type=atype,
                        resource_accessed=resource,
                        bytes_transferred=int(bytes_tx * rng.uniform(0.8, 1.2)) if bytes_tx else 0,
                        detail=detail if detail else None,
                    )
                    ev.timestamp = ts
                    db.add(ev)

            # ── Anomaly + Risk scores ──
            sigs = _risk_signals(profile, base, day_idx, total_days)
            an = AnomalyScore(
                user_id=uid,
                if_score=round(sigs["signal_a"] * rng.uniform(0.9, 1.0), 4),
                lstm_score=round(sigs["signal_a"] * rng.uniform(0.85, 1.05), 4),
                signal_a=sigs["signal_a"],
            )
            an.scored_at = day_ts
            db.add(an)

            rs = RiskScore(
                user_id=uid,
                signal_a=sigs["signal_a"], signal_b=sigs["signal_b"],
                signal_c=sigs["signal_c"], signal_d=sigs["signal_d"],
                raw_score_r=sigs["raw_r"], probability_p=sigs["prob_p"],
                risk_band=sigs["band"],
                alpha=0.5, beta=0.2, gamma=0.2, delta=0.1,
                context_snapshot={},
            )
            rs.computed_at = day_ts
            db.add(rs)

        db.commit()
        print(f"  Day -{day_offset}: events + scores seeded for {len(PERSONAS)} users")

    # ── Seed alerts for suspicious/threat users ──────────────────────────────
    print("\nSeeding alerts...")
    alert_targets = [p for p in PERSONAS if p["profile"] in ("suspicious", "threat")]
    for p in alert_targets:
        uid = p["user_id"]
        profile = p["profile"]
        band = "CRITICAL" if profile == "threat" else "HIGH"
        score = rng.uniform(85, 99) if band == "CRITICAL" else rng.uniform(65, 84)
        msg = (
            f"Insider threat indicators detected for {p['name']}: "
            f"{'large data exfiltration via USB + external HTTP uploads + after-hours logins' if profile == 'threat' else 'unusual file access patterns and off-hours activity'}"
        )
        a = Alert(
            user_id=uid,
            signal_a=p["base_raw"],
            risk_score=round(score, 1),
            risk_band=band,
            message=msg,
            status=AlertStatus.pending,
        )
        a.created_at = now - timedelta(hours=rng.randint(1, 12))
        db.add(a)
        print(f"  [{band}] Alert for {p['name']}")

    db.commit()
    db.close()

    print("\n" + "="*60)
    print("FYP Demo data seeded successfully!")
    print(f"  {len([p for p in PERSONAS if p['profile']=='normal'])} normal users (LOW risk)")
    print(f"  {len([p for p in PERSONAS if p['profile']=='suspicious'])} suspicious users (MEDIUM/HIGH risk)")
    print(f"  {len([p for p in PERSONAS if p['profile']=='threat'])} insider threats (HIGH/CRITICAL risk)")
    print("\nDemo login password for all users: Demo@1234")
    print("="*60)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="FYP Demo Data Seeder")
    parser.add_argument("--wipe", action="store_true", help="Wipe existing demo data before seeding")
    args = parser.parse_args()
    seed(wipe=args.wipe)
