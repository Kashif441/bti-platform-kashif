import pytest
from app.services.baseline_service import compute_deviation
from app.models.baseline import UserBaseline

def test_compute_deviation():
    baseline = UserBaseline(
        user_id="1",
        history_days=15,
        baseline_dimensions={
            "file_access": {"mean": 10.0, "stddev": 2.0}
        }
    )
    
    current_metrics = {"file_access": 15.0} # 15 - 10 = 5. 5 / 2 = 2.5 Z-score.
    
    result = compute_deviation(baseline, current_metrics)
    assert not result["cold_start"]
    assert result["z_scores"]["file_access"] == 2.5
    
    # max_z = 2.5. signal_b = min(1.0, 2.5 / 4.0) = 0.625
    assert result["signal_b"] == 0.625

def test_cold_start():
    baseline = UserBaseline(
        user_id="1",
        history_days=5, # < 14
        baseline_dimensions={}
    )
    
    result = compute_deviation(baseline, {})
    assert result["cold_start"]
