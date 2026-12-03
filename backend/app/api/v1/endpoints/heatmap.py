"""
app/api/v1/endpoints/heatmap.py
M8 Heatmap - departmental risk posture built from real risk scores.

Departments come from the users/departments tables (monitored ids such as
'alice_chen' match the user alice.chen@...). Accounts that match no employee are
grouped as "Unassigned". A department's score is the mean of its members' latest
display scores, the same number each member shows on their profile.
"""
import logging
from collections import defaultdict
from datetime import timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.user import User, Department
from app.models.risk import RiskScore
from app.models.event import NormalizedEvent
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_roles, MANAGER_ROLES
from app.services.risk_engine import sigmoid_transform, to_display_score, classify_band

logger = logging.getLogger("bti.heatmap")
router = APIRouter(tags=["Heatmap - M8"])

UNASSIGNED = "Unassigned"


def _department_lookup(db: Session) -> Dict[str, str]:
    names = {d.id: d.name for d in db.query(Department).all()}
    lookup: Dict[str, str] = {}
    for u in db.query(User).all():
        dept = names.get(u.department_id)
        if not dept or not u.email:
            continue
        local = u.email.split("@")[0]
        for key in (u.email.lower(), local.lower(), local.replace(".", "_").lower(), str(u.id)):
            lookup.setdefault(key, dept)
    return lookup


def _collect(db: Session):
    """Per-user latest score and per-user-per-day last score, plus department membership."""
    lookup = _department_lookup(db)
    latest: Dict[str, Dict[str, Any]] = {}
    daily: Dict[str, Dict[Any, int]] = defaultdict(dict)

    rows = (db.query(RiskScore.user_id, RiskScore.raw_score_r, RiskScore.computed_at)
            .filter(RiskScore.raw_score_r.isnot(None))
            .order_by(RiskScore.computed_at.asc(), RiskScore.id.asc())
            .all())
    for uid, raw, at in rows:
        uid = str(uid)
        score = to_display_score(sigmoid_transform(raw))
        latest[uid] = {"score": score, "computed_at": at}
        if at:
            daily[uid][at.date()] = score

    events = dict(db.query(NormalizedEvent.user_id, func.count(NormalizedEvent.id))
                  .group_by(NormalizedEvent.user_id).all())
    dept_of = {uid: lookup.get(uid.lower(), UNASSIGNED) for uid in latest}
    return latest, daily, events, dept_of


@router.get("/departments", status_code=200)
def get_department_risk(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_roles(current_user, MANAGER_ROLES)
    latest, _, events, dept_of = _collect(db)

    members: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for uid, info in latest.items():
        members[dept_of[uid]].append({
            "user_id":     uid,
            "score":       info["score"],
            "risk_band":   classify_band(info["score"]),
            "events":      int(events.get(uid, 0)),
            "computed_at": info["computed_at"].isoformat() if info["computed_at"] else None,
        })

    result = []
    for dept, ms in members.items():
        ms.sort(key=lambda m: m["score"], reverse=True)
        avg = round(sum(m["score"] for m in ms) / len(ms))
        result.append({
            "department":     dept,
            "avg_risk_score": avg,
            "max_risk_score": ms[0]["score"],
            "risk_band":      classify_band(avg),
            "user_count":     len(ms),
            "total_events":   sum(m["events"] for m in ms),
            "members":        ms,
        })
    result.sort(key=lambda d: (d["department"] == UNASSIGNED, -d["avg_risk_score"]))
    return result


@router.get("/grid", status_code=200)
def get_department_grid(days: Optional[int] = Query(None, ge=1, le=90), db: Session = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    """Department x day matrix ending on the most recent scored day.
    Without `days`, it spans all scored days (capped at 30)."""
    require_roles(current_user, MANAGER_ROLES)
    _, daily, _, dept_of = _collect(db)
    all_days = [d for per_user in daily.values() for d in per_user]
    if not all_days:
        return {"dates": [], "rows": []}

    end = max(all_days)
    if days is None:
        days = min(30, (end - min(all_days)).days + 1)
    dates = [end - timedelta(days=i) for i in range(days - 1, -1, -1)]

    per_dept: Dict[str, Dict[Any, List[int]]] = defaultdict(lambda: defaultdict(list))
    for uid, per_day in daily.items():
        for day, score in per_day.items():
            per_dept[dept_of.get(uid, UNASSIGNED)][day].append(score)

    rows = []
    for dept in sorted(per_dept, key=lambda d: (d == UNASSIGNED, d)):
        cells = []
        for day in dates:
            scores = per_dept[dept].get(day, [])
            cells.append({
                "date":  day.isoformat(),
                "score": round(sum(scores) / len(scores)) if scores else None,
                "users": len(scores),
            })
        rows.append({"department": dept, "cells": cells})
    return {"dates": [d.isoformat() for d in dates], "rows": rows}


@router.get("/departments/{department}/trend", status_code=200)
def get_department_trend(department: str, days: Optional[int] = Query(None, ge=1, le=90), db: Session = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    require_roles(current_user, MANAGER_ROLES)
    grid = get_department_grid(days, db, current_user)
    row: Optional[Dict[str, Any]] = next((r for r in grid["rows"] if r["department"] == department), None)
    if row is None:
        raise HTTPException(status_code=404, detail=f"No scored users in department '{department}'.")
    return [{"date": c["date"], "avg_risk_score": c["score"], "users": c["users"]}
            for c in row["cells"] if c["score"] is not None]
