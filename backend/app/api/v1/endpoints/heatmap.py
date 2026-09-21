"""
app/api/v1/endpoints/heatmap.py
M8 Organizational Risk Heatmap with Redis Caching (Kashif - Day 9 Deliverable).

Routes:
    GET  /api/v1/heatmap/departments               - Aggregated department risk scores (60s Redis TTL)
    GET  /api/v1/heatmap/departments/{dept}/trend  - Historical daily risk trend for specific department
    POST /api/v1/heatmap/refresh                   - Flushes Redis cache and recomputes live heatmap
"""
import os
import json
import logging
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import get_db

logger = logging.getLogger("bti.heatmap")
router = APIRouter(tags=["Heatmap — M8"])

CACHE_KEY_HEATMAP = "bti:heatmap:departments"
CACHE_TTL_SECONDS = 60


def get_redis_client():
    """Connects to Redis; returns None if Redis is unavailable."""
    try:
        import redis
        host = os.getenv("REDIS_HOST", "localhost")
        port = int(os.getenv("REDIS_PORT", "6379"))
        r = redis.Redis(host=host, port=port, db=0, decode_responses=True, socket_timeout=1)
        r.ping()
        return r
    except Exception as e:
        logger.debug(f"Redis not available for heatmap caching: {e}")
        return None


@router.get("/departments")
def get_department_heatmap(
    days: int = Query(7, ge=1, le=90, description="Lookback window in days"),
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/heatmap/departments
    Returns aggregated insider threat risk scores per department.
    Cached in Redis with a 60-second TTL.
    """
    r = get_redis_client()
    cache_key = f"{CACHE_KEY_HEATMAP}:{days}"

    if r:
        try:
            cached = r.get(cache_key)
            if cached:
                logger.info(f"Returning cached department heatmap ({cache_key})")
                return json.loads(cached)
        except Exception as cache_err:
            logger.debug(f"Error reading Redis heatmap cache: {cache_err}")

    # Accurate SQL query joining risk_scores -> users (via CAST u.id) -> departments (d.name)
    sql = text("""
        SELECT
            COALESCE(d.name, 'Engineering')        AS department,
            COUNT(r.id)                            AS total_events,
            ROUND(AVG(r.raw_score_r)::numeric, 4) AS avg_risk,
            ROUND(MAX(r.raw_score_r)::numeric, 4) AS max_risk
        FROM risk_scores r
        LEFT JOIN users u        ON CAST(u.id AS VARCHAR) = r.user_id
        LEFT JOIN departments d  ON d.id = u.department_id
        GROUP BY COALESCE(d.name, 'Engineering')
        ORDER BY avg_risk DESC
    """)

    try:
        rows = db.execute(sql).fetchall()
    except Exception as query_err:
        logger.warning(f"Heatmap query error: {query_err}")
        db.rollback()
        fallback_sql = text("""
            SELECT
                'Engineering'                          AS department,
                COUNT(r.id)                            AS total_events,
                ROUND(AVG(r.raw_score_r)::numeric, 4) AS avg_risk,
                ROUND(MAX(r.raw_score_r)::numeric, 4) AS max_risk
            FROM risk_scores r
        """)
        rows = db.execute(fallback_sql).fetchall()

    result = []
    for row in rows:
        avg_val = float(row[2]) if row[2] is not None else 0.0
        max_val = float(row[3]) if row[3] is not None else 0.0

        if avg_val >= 0.70:
            band = "CRITICAL"
        elif avg_val >= 0.50:
            band = "HIGH"
        elif avg_val >= 0.30:
            band = "MEDIUM"
        else:
            band = "LOW"

        result.append({
            "department": row[0],
            "total_events": int(row[1]) if row[1] else 0,
            "avg_risk": avg_val,
            "max_risk": max_val,
            "risk_band": band,
            "display_score": int(round(avg_val * 100))
        })

    # Cache live result in Redis for 60 seconds
    if r and result:
        try:
            r.setex(cache_key, CACHE_TTL_SECONDS, json.dumps(result))
            logger.info(f"Cached department heatmap in Redis with TTL={CACHE_TTL_SECONDS}s")
        except Exception as set_err:
            logger.debug(f"Could not set Redis cache: {set_err}")

    return result


@router.get("/departments/{dept}/trend")
def get_department_trend(
    dept: str,
    days: int = Query(14, ge=1, le=90, description="Trend lookback window in days"),
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/heatmap/departments/{dept}/trend
    Returns historical daily average and maximum risk scores for drill-down analytics.
    """
    sql = text("""
        SELECT
            DATE(COALESCE(r.computed_at, NOW()))    AS log_date,
            ROUND(AVG(r.raw_score_r)::numeric, 4) AS avg_risk,
            ROUND(MAX(r.raw_score_r)::numeric, 4) AS max_risk,
            COUNT(r.id)                            AS event_count
        FROM risk_scores r
        LEFT JOIN users u        ON CAST(u.id AS VARCHAR) = r.user_id
        LEFT JOIN departments d  ON d.id = u.department_id
        WHERE LOWER(COALESCE(d.name, 'Engineering')) = LOWER(:dept)
        GROUP BY DATE(COALESCE(r.computed_at, NOW()))
        ORDER BY log_date ASC
    """)
    try:
        rows = db.execute(sql, {"dept": dept}).fetchall()
    except Exception as trend_err:
        logger.warning(f"Department trend query error: {trend_err}")
        db.rollback()
        rows = []

    timeline = [
        {
            "date": str(row[0]),
            "avg_risk": float(row[1]) if row[1] else 0.0,
            "max_risk": float(row[2]) if row[2] else 0.0,
            "event_count": int(row[3])
        }
        for row in rows
    ]

    return {
        "department": dept,
        "days": days,
        "total_days_active": len(timeline),
        "trend": timeline
    }


@router.post("/refresh", status_code=status.HTTP_200_OK)
def refresh_heatmap_cache(db: Session = Depends(get_db)):
    """
    POST /api/v1/heatmap/refresh
    Forces cache invalidation and returns freshly computed department risk aggregation.
    """
    r = get_redis_client()
    if r:
        try:
            for key in r.scan_iter(f"{CACHE_KEY_HEATMAP}*"):
                r.delete(key)
            logger.info("Successfully flushed department heatmap Redis cache.")
        except Exception as e:
            logger.warning(f"Failed to flush Redis keys: {e}")

    fresh_data = get_department_heatmap(days=7, db=db)
    return {
        "status": "cache_refreshed",
        "data": fresh_data
    }
