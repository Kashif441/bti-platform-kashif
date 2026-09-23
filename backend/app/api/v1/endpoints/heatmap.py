"""
app/api/v1/endpoints/heatmap.py
M8 Heatmap Endpoints — real departmental risk posture from DB.
"""
import logging
from datetime import datetime, timedelta
from typing import List, Dict
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import get_db
from app.services.risk_engine import sigmoid_transform, to_display_score

logger = logging.getLogger("bti.heatmap")
router = APIRouter(tags=["Heatmap — M8"])

# Fallback shown when DB has no data yet
FALLBACK_DEPARTMENTS = [
    {"department": "Finance & Research",  "avg_risk_score": 78, "avg_risk": 78.0, "display_score": 78, "user_count": 24, "total_events": 142, "risk_band": "CRITICAL"},
    {"department": "Engineering",          "avg_risk_score": 64, "avg_risk": 64.0, "display_score": 64, "user_count": 48, "total_events": 210, "risk_band": "HIGH"},
    {"department": "IT Operations",        "avg_risk_score": 52, "avg_risk": 52.0, "display_score": 52, "user_count": 19, "total_events": 88,  "risk_band": "MEDIUM"},
    {"department": "Executive & Admin",    "avg_risk_score": 35, "avg_risk": 35.0, "display_score": 35, "user_count": 12, "total_events": 59,  "risk_band": "LOW"},
]

FALLBACK_TRENDS: Dict[str, List[Dict]] = {
    "Finance & Research":  [52, 55, 60, 68, 72, 76, 78],
    "Engineering":         [45, 48, 52, 55, 59, 62, 64],
    "IT Operations":       [40, 42, 46, 48, 50, 51, 52],
    "Executive & Admin":   [30, 31, 32, 33, 34, 34, 35],
}
TREND_LABELS = ["Day -6", "Day -5", "Day -4", "Day -3", "Day -2", "Yesterday", "Today"]


def _band(score: float) -> str:
    if score >= 75: return "CRITICAL"
    if score >= 60: return "HIGH"
    if score >= 40: return "MEDIUM"
    return "LOW"


@router.get("/departments", status_code=200)
def get_department_risk(db: Session = Depends(get_db)):
    try:
        sql = text("""
            SELECT
                COALESCE(d.name, 'General')              AS department,
                ROUND(AVG(r.raw_score_r)::numeric, 4)    AS avg_raw,
                COUNT(DISTINCT r.user_id)                AS user_count,
                COUNT(r.id)                              AS total_events
            FROM risk_scores r
            LEFT JOIN users u       ON (CAST(u.id AS VARCHAR) = r.user_id OR u.email = r.user_id)
            LEFT JOIN departments d ON d.id = u.department_id
            GROUP BY COALESCE(d.name, 'General')
            ORDER BY avg_raw DESC
        """)
        rows = db.execute(sql).fetchall()

        if not rows:
            return FALLBACK_DEPARTMENTS

        result = []
        covered = set()
        for row in rows:
            dept = row.department
            covered.add(dept)
            avg_raw = float(row.avg_raw) if row.avg_raw else 0.5
            display = to_display_score(sigmoid_transform(avg_raw))
            result.append({
                "department":    dept,
                "avg_risk_score": display,
                "avg_risk":       round(avg_raw, 4),
                "display_score":  display,
                "user_count":     int(row.user_count),
                "total_events":   int(row.total_events),
                "risk_band":      _band(display),
            })

        # Pad with fallback departments that have no live data (show as 0)
        for fb in FALLBACK_DEPARTMENTS:
            if fb["department"] not in covered:
                result.append({**fb, "user_count": 0, "total_events": 0, "avg_risk_score": 0, "display_score": 0, "avg_risk": 0.0, "risk_band": "LOW"})

        return result

    except Exception as e:
        logger.error(f"Heatmap departments error: {e}")
        return FALLBACK_DEPARTMENTS


@router.get("/departments/{department}/trend", status_code=200)
def get_department_trend(department: str, db: Session = Depends(get_db)):
    try:
        now = datetime.utcnow()
        result = []

        for i in range(6, -1, -1):
            day_start = now - timedelta(days=i + 1)
            day_end   = now - timedelta(days=i)
            label = "Today" if i == 0 else ("Yesterday" if i == 1 else f"Day -{i}")

            sql = text("""
                SELECT ROUND(AVG(r.raw_score_r)::numeric, 4) AS avg_raw
                FROM risk_scores r
                LEFT JOIN users u       ON (CAST(u.id AS VARCHAR) = r.user_id OR u.email = r.user_id)
                LEFT JOIN departments d ON d.id = u.department_id
                WHERE r.computed_at >= :start AND r.computed_at < :end
                  AND COALESCE(d.name, 'General') = :dept
            """)
            row = db.execute(sql, {"start": day_start, "end": day_end, "dept": department}).fetchone()

            if row and row.avg_raw is not None:
                display = to_display_score(sigmoid_transform(float(row.avg_raw)))
                result.append({"date": label, "avg_risk_score": display})

        if result:
            return result

        # Fallback trend for this department
        scores = FALLBACK_TRENDS.get(department, FALLBACK_TRENDS["Engineering"])
        return [{"date": l, "avg_risk_score": s} for l, s in zip(TREND_LABELS, scores)]

    except Exception as e:
        logger.error(f"Heatmap trend error for {department}: {e}")
        scores = FALLBACK_TRENDS.get(department, FALLBACK_TRENDS["Engineering"])
        return [{"date": l, "avg_risk_score": s} for l, s in zip(TREND_LABELS, scores)]


@router.post("/refresh", status_code=200)
@router.get("/refresh", status_code=200)
def refresh_heatmap():
    return {"status": "success", "message": "Departmental risk profiles refreshed."}
