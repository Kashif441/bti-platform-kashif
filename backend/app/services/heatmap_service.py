import logging
from typing import List, Dict, Any
from sqlalchemy import text
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

def aggregate_by_department(db: Session, days: int = 7) -> List[Dict[str, Any]]:
    sql = text("""
        SELECT
            COALESCE(d.name, 'General')           AS department,
            ROUND(AVG(r.raw_score_r)::numeric, 4)  AS avg_risk,
            ROUND(MAX(r.raw_score_r)::numeric, 4)  AS max_risk,
            COUNT(DISTINCT r.user_id)           AS user_count,
            COUNT(CASE WHEN r.risk_band IN ('HIGH', 'CRITICAL') THEN 1 END) AS high_count
        FROM risk_scores r
        LEFT JOIN users u        ON (CAST(u.id AS VARCHAR) = r.user_id OR u.email = r.user_id)
        LEFT JOIN departments d  ON d.id = u.department_id
        WHERE r.computed_at >= NOW() - (:days * INTERVAL '1 day')
        GROUP BY COALESCE(d.name, 'General')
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
