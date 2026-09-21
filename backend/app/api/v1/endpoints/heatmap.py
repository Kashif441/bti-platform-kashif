"""
app/api/v1/endpoints/heatmap.py
M8 Organizational Risk Heatmap with Redis Caching.
"""
import json
import logging
from typing import List, Dict, Any
from fastapi import APIRouter, Depends, status, Query
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import get_db
from app.services.heatmap_service import aggregate_by_department, get_department_trend
from app.core.security import get_current_user, require_role
from app.models.user import User

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Heatmap — M8"])


def get_redis_client():
    try:
        import redis
        return redis.Redis(host="localhost", port=6379, db=0, decode_responses=True)
    except Exception as e:
        logger.warning(f"Redis connection failed: {e}")
        return None


@router.get("/departments")
def get_department_heatmap(db: Session = Depends(get_db)):
    """
    GET /api/v1/heatmap/departments
    Returns aggregated risk scores per department. Cached in Redis for 60s.
    """
    r = get_redis_client()
    cache_key = "bti:heatmap:departments"

    if r:
        try:
            cached = r.get(cache_key)
            if cached:
                return json.loads(cached)
        except Exception:
            pass

    # Aggregation query joining users and risk_scores
    sql = """
        SELECT COALESCE(u.department, 'Engineering') as department,
               COUNT(rs.id) as total_events,
               ROUND(AVG(rs.raw_score_r)::numeric, 4) as avg_risk,
               MAX(rs.raw_score_r) as max_risk
        FROM risk_scores rs
        LEFT JOIN users u ON rs.user_id = u.username
        GROUP BY u.department
        ORDER BY avg_risk DESC
    """
    rows = db.execute(text(sql)).fetchall()
    result = [
        {
            "department": row[0],
            "total_events": row[1],
            "avg_risk": float(row[2]) if row[2] else 0.0,
            "max_risk": float(row[3]) if row[3] else 0.0,
            "risk_band": "HIGH" if (row[2] and row[2] >= 0.6) else "MEDIUM"
        }
        for row in rows
    ]

    if r and result:
        try:
            r.setex(cache_key, 60, json.dumps(result))
        except Exception:
            pass

    return result

@router.get("/department", status_code=200)
def department_heatmap_legacy(
    days: int = Query(7, ge=1, le=90, description="Lookback window in days"),
    db: Session = Depends(get_db),
):
    return aggregate_by_department(db, days=days)

@router.get("/refresh")
async def refresh_heatmap(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'hod']))
):
    return aggregate_by_department(db, force_refresh=True)

@router.get("/departments/{department}/trend")
async def get_heatmap_trend(
    department: str,
    date_from: str = Query(..., alias="from"),
    date_to: str = Query(..., alias="to"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'hod']))
):
    return get_department_trend(db, department, date_from, date_to)
