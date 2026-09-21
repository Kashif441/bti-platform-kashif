from sqlalchemy.orm import Session
from sqlalchemy import text
from datetime import datetime, timedelta

# Simple in-memory cache for demonstration (in production, use Redis)
heatmap_cache = {
    "data": None,
    "timestamp": None
}
CACHE_TTL_SECONDS = 60

def aggregate_by_department(db: Session, days: int = 7) -> List[Dict[str, Any]]:
    """
    Compute department-level average risk score for the last N days.

    Joins risk_scores → users (via user_id) → departments.
    Returns list of {department, avg_risk, max_risk, user_count, high_count}.

    Requires:
        - risk_scores table (migration 010)
        - users table with department_id column (migration 001)
        - departments table (migration 001)
    """
    sql = text("""
        SELECT
            d.name                              AS department,
            ROUND(AVG(r.raw_score_r)::numeric, 4)  AS avg_risk,
            ROUND(MAX(r.raw_score_r)::numeric, 4)  AS max_risk,
            COUNT(DISTINCT r.user_id)           AS user_count,
            COUNT(CASE WHEN r.risk_band IN ('HIGH', 'CRITICAL') THEN 1 END)
                                                AS high_count
        FROM risk_scores r
        JOIN users u        ON u.id = r.user_id
        JOIN departments d  ON d.id = u.department_id
        WHERE r.computed_at >= NOW() - INTERVAL ':days days'
        GROUP BY d.name
        ORDER BY avg_risk DESC
    """)
    rows = db.execute(sql, {"days": days}).fetchall()
    return [
        {
            "department":  row.department,
            "avg_risk":    float(row.avg_risk),
            "max_risk":    float(row.max_risk),
            "user_count":  row.user_count,
            "high_count":  row.high_count,
        }
        for row in rows
    ]

def get_department_trend(db: Session, department_name: str, date_from: str, date_to: str):
    # Mocked trend data based on spec, since we don't have historical aggregation set up
    # In production, this would query a materialized view or historical snapshots
    return [
        { "date": date_from, "avg_risk_score": 24.1 },
        { "date": "2026-09-02", "avg_risk_score": 28.5 },
        { "date": date_to, "avg_risk_score": 96.0 }
    ]
