import pytest
from app.services.heatmap_service import get_department_trend

def test_get_department_trend():
    trend = get_department_trend(None, "Finance", "2026-09-01", "2026-09-10")
    assert len(trend) == 3
    assert trend[0]["date"] == "2026-09-01"
    assert trend[2]["avg_risk_score"] == 96.0
