from sqlalchemy.orm import Session
from sqlalchemy import text
from datetime import datetime, timedelta

# Simple in-memory cache for demonstration (in production, use Redis)
heatmap_cache = {
    "data": None,
    "timestamp": None
}
CACHE_TTL_SECONDS = 60

def aggregate_by_department(db: Session, force_refresh: bool = False):
    global heatmap_cache
    
    if not force_refresh and heatmap_cache["data"] and heatmap_cache["timestamp"]:
        if (datetime.utcnow() - heatmap_cache["timestamp"]).total_seconds() < CACHE_TTL_SECONDS:
            return heatmap_cache["data"]

    # Raw SQL as per spec
    query = text("""
        SELECT 
            d.name AS department,
            ROUND(AVG(r.raw_score_r)::numeric, 2) AS avg_risk_score,
            COUNT(DISTINCT u.id) AS total_users,
            COUNT(DISTINCT CASE WHEN r.raw_score_r >= 75 THEN u.id END) AS high_risk_users
        FROM risk_scores r
        JOIN users u ON r.user_id = cast(u.id as varchar)
        JOIN departments d ON u.department_id = d.id
        WHERE r.timestamp >= NOW() - INTERVAL '24 hours'
        GROUP BY d.name;
    """)
    
    try:
        result = db.execute(query).fetchall()
        
        departments_data = []
        for row in result:
            score = float(row.avg_risk_score) if row.avg_risk_score else 0.0
            
            status = "low"
            if score >= 75:
                status = "critical"
            elif score >= 40:
                status = "moderate"
                
            departments_data.append({
                "department": row.department,
                "avg_risk_score": score,
                "total_users": row.total_users,
                "high_risk_users": row.high_risk_users,
                "status": status
            })
            
        heatmap_cache["data"] = departments_data
        heatmap_cache["timestamp"] = datetime.utcnow()
        
        return departments_data
    except Exception as e:
        # Fallback empty data if tables don't exist yet (e.g. Moueed hasn't run his migrations)
        print(f"Error querying heatmap data (likely missing risk_scores table): {e}")
        return []

def get_department_trend(db: Session, department_name: str, date_from: str, date_to: str):
    # Mocked trend data based on spec, since we don't have historical aggregation set up
    # In production, this would query a materialized view or historical snapshots
    return [
        { "date": date_from, "avg_risk_score": 24.1 },
        { "date": "2026-09-02", "avg_risk_score": 28.5 },
        { "date": date_to, "avg_risk_score": 96.0 }
    ]
