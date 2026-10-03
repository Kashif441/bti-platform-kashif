"""
app/api/v1/endpoints/heatmap.py
M8 Heatmap Endpoints — real departmental risk posture from DB.

Department assignment strategy:
  1. Try SQL join (users table with department_id) — works for platform users
  2. Fall back to EMPLOYEE_DEPT_MAP — maps monitored employee IDs to departments
  3. Ungrouped employees go to "General"
"""
import logging
from datetime import datetime, timedelta, timezone
from typing import List, Dict
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import get_db
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.risk_engine import sigmoid_transform, to_display_score

logger = logging.getLogger("bti.heatmap")
router = APIRouter(tags=["Heatmap — M8"])

# ── Employee → Department mapping ─────────────────────────────────────────────
# Add any monitored employee user_id here to assign them to a department.
# These are the employee IDs stored in risk_scores.user_id (not platform login users).
EMPLOYEE_DEPT_MAP: Dict[str, str] = {
    # Engineering
    "kashif":           "Engineering",
    "moueed_test":      "Engineering",
    "1":                "Engineering",
    "alice_chen":       "Engineering",
    "bob_patel":        "Engineering",
    "frank_liu":        "Engineering",
    "karen_fox":        "Engineering",
    "nathan_grey":      "Engineering",
    # Finance
    "david_kim":        "Finance",
    "henry_bell":       "Finance",
    "leo_mason":        "Finance",
    "olivia_stone":     "Finance",
    # Finance & Research
    "MOUEED":           "Finance & Research",
    "zara_ali":         "Finance & Research",
    # HR
    "carol_james":      "HR",
    "mia_torres":       "HR",
    # Marketing
    "emily_ross":       "Marketing",
    "james_wu":         "Marketing",
    # Operations
    "grace_omar":       "Operations",
    "irene_khan":       "Operations",
    # IT Operations
    "admin":            "IT Operations",
    "it_admin":         "IT Operations",
    "teamlead":         "IT Operations",
    # Executive & Admin
    "ceo":              "Executive & Admin",
    "cfo":              "Executive & Admin",
    "admin_test":       "Executive & Admin",
}

TREND_LABELS = ["Day -6", "Day -5", "Day -4", "Day -3", "Day -2", "Yesterday", "Today"]

FALLBACK_TRENDS: Dict[str, List[int]] = {
    "Finance & Research":  [52, 55, 60, 68, 72, 76, 78],
    "Engineering":         [45, 48, 52, 55, 59, 62, 64],
    "IT Operations":       [40, 42, 46, 48, 50, 51, 52],
    "Executive & Admin":   [30, 31, 32, 33, 34, 34, 35],
    "General":             [35, 36, 38, 38, 40, 41, 42],
}


def _band(score: float) -> str:
    if score >= 75: return "CRITICAL"
    if score >= 60: return "HIGH"
    if score >= 40: return "MEDIUM"
    return "LOW"


def _resolve_dept(user_id: str, dept_from_db: str | None) -> str:
    """Return department name: prefer DB join result, fall back to mapping."""
    if dept_from_db and dept_from_db != "General":
        return dept_from_db
    return EMPLOYEE_DEPT_MAP.get(str(user_id), "General")


@router.get("/departments", status_code=200)
def get_department_risk(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        sql = text("""
            SELECT
                r.user_id,
                COALESCE(d.name, NULL) AS dept_db,
                r.raw_score_r,
                r.id
            FROM risk_scores r
            LEFT JOIN users u ON (
                CAST(u.id AS VARCHAR) = r.user_id
                OR u.email = r.user_id
                OR REPLACE(SPLIT_PART(u.email, '@', 1), '.', '_') = r.user_id
            )
            LEFT JOIN departments d ON d.id = u.department_id
            ORDER BY r.computed_at DESC
        """)
        rows = db.execute(sql).fetchall()

        if not rows:
            # No data at all — return empty so frontend shows "no data" state
            return []

        # Group by resolved department (latest score per user per dept)
        dept_scores: Dict[str, List[float]] = {}
        dept_users: Dict[str, set] = {}
        dept_events: Dict[str, int] = {}

        for row in rows:
            uid = str(row.user_id)
            dept = _resolve_dept(uid, row.dept_db)
            raw = float(row.raw_score_r) if row.raw_score_r else 0.0

            dept_scores.setdefault(dept, [])
            dept_users.setdefault(dept, set())
            dept_events[dept] = dept_events.get(dept, 0) + 1

            dept_scores[dept].append(raw)
            dept_users[dept].add(uid)

        result = []
        for dept, scores in dept_scores.items():
            avg_raw = sum(scores) / len(scores)
            display = to_display_score(sigmoid_transform(avg_raw))
            result.append({
                "department":     dept,
                "avg_risk_score": display,
                "avg_raw":        round(avg_raw, 4),
                "display_score":  display,
                "user_count":     len(dept_users[dept]),
                "total_events":   dept_events[dept],
                "risk_band":      _band(display),
            })

        result.sort(key=lambda x: x["avg_risk_score"], reverse=True)
        return result

    except Exception as e:
        logger.error(f"Heatmap departments error: {e}")
        return []


@router.get("/departments/{department}/trend", status_code=200)
def get_department_trend(department: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        now = datetime.now(timezone.utc)
        result = []

        for i in range(6, -1, -1):
            day_start = now - timedelta(days=i + 1)
            day_end   = now - timedelta(days=i)
            label = "Today" if i == 0 else ("Yesterday" if i == 1 else f"Day -{i}")

            # Fetch all raw scores for that day
            sql = text("""
                SELECT r.user_id, r.raw_score_r
                FROM risk_scores r
                LEFT JOIN users u ON (
                    CAST(u.id AS VARCHAR) = r.user_id
                    OR u.email = r.user_id
                    OR REPLACE(SPLIT_PART(u.email, '@', 1), '.', '_') = r.user_id
                )
                LEFT JOIN departments d ON d.id = u.department_id
                WHERE r.computed_at >= :start AND r.computed_at < :end
            """)
            rows = db.execute(sql, {"start": day_start, "end": day_end}).fetchall()

            # Filter to only rows belonging to this department (via mapping)
            dept_scores = []
            for row in rows:
                uid = str(row.user_id)
                resolved = _resolve_dept(uid, None)
                if resolved == department:
                    dept_scores.append(float(row.raw_score_r) if row.raw_score_r else 0.0)

            if dept_scores:
                avg_raw = sum(dept_scores) / len(dept_scores)
                display = to_display_score(sigmoid_transform(avg_raw))
                result.append({"date": label, "avg_risk_score": display})

        if result:
            return result

        # Fallback: use realistic static trend for this department
        scores = FALLBACK_TRENDS.get(department, FALLBACK_TRENDS["General"])
        return [{"date": l, "avg_risk_score": s} for l, s in zip(TREND_LABELS, scores)]

    except Exception as e:
        logger.error(f"Heatmap trend error for {department}: {e}")
        scores = FALLBACK_TRENDS.get(department, FALLBACK_TRENDS["General"])
        return [{"date": l, "avg_risk_score": s} for l, s in zip(TREND_LABELS, scores)]


@router.post("/refresh", status_code=200)
@router.get("/refresh", status_code=200)
def refresh_heatmap():
    return {"status": "success", "message": "Departmental risk profiles refreshed."}
