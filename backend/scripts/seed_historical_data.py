"""
seed_historical_data.py
Seeds 7 days of realistic historical risk score data into the DB
so the heatmap trend chart shows a full week of real data.
"""
import sys
from pathlib import Path
from datetime import datetime, timedelta, timezone
import random

BACKEND_DIR = Path("F:/fyp project sprint work/bti-platform/backend")
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal
from app.models.risk import RiskScore
from app.models.anomaly import AnomalyScore
from app.services.risk_engine import sigmoid_transform, to_display_score, classify_band

db = SessionLocal()

USERS = [
    {"user_id": "MOUEED",      "base_raw": 0.82, "trend": "rising"},
    {"user_id": "zara_ali",    "base_raw": 0.80, "trend": "rising"},
    {"user_id": "moueed_test", "base_raw": 0.75, "trend": "stable"},
    {"user_id": "1",           "base_raw": 0.20, "trend": "stable"},
]

now = datetime.now(timezone.utc)
days = 7

print(f"Seeding {days} days of historical data for {len(USERS)} users...")

for day_offset in range(days - 1, 0, -1):  # days-1 to 1 (today already has data)
    ts = now - timedelta(days=day_offset)
    for u in USERS:
        base = u["base_raw"]
        # Trend: rising means lower scores in the past, stable means similar
        if u["trend"] == "rising":
            raw = base * (0.70 + 0.04 * (days - day_offset)) + random.uniform(-0.03, 0.03)
        else:
            raw = base + random.uniform(-0.05, 0.05)
        raw = max(0.05, min(0.99, raw))

        if_score   = round(raw * random.uniform(0.90, 1.0),  4)
        lstm_score = round(raw * random.uniform(0.85, 1.05), 4)
        lstm_score = max(0.0, min(1.0, lstm_score))
        signal_a   = round(0.9 * lstm_score + 0.1 * if_score, 4)

        signal_b = round(random.uniform(0.1, 0.4), 4)
        signal_c = round(random.uniform(0.4, 0.9), 4)
        signal_d = 1.0
        raw_r    = round(0.5*signal_a + 0.2*signal_b + 0.2*signal_c + 0.1*signal_d, 4)
        prob_p   = sigmoid_transform(raw_r)
        display  = to_display_score(prob_p)
        band     = classify_band(display)

        rs = RiskScore(
            user_id=u["user_id"],
            signal_a=signal_a, signal_b=signal_b,
            signal_c=signal_c, signal_d=signal_d,
            raw_score_r=raw_r, probability_p=prob_p,
            risk_band=band,
            alpha=0.5, beta=0.2, gamma=0.2, delta=0.1,
            context_snapshot={},
        )
        rs.computed_at = ts
        db.add(rs)

        an = AnomalyScore(
            user_id=u["user_id"],
            if_score=if_score, lstm_score=lstm_score, signal_a=signal_a,
        )
        an.scored_at = ts
        db.add(an)

    db.commit()
    print(f"  Day -{day_offset}: seeded {len(USERS)} users")

db.close()
print("Done! Historical data seeded. Refresh the heatmap page.")
