"""
Tests for XGBoostService — verifies the model loads and scores correctly.
Run with: pytest tests/test_xgboost.py -v
"""
import pytest
import os

ARTIFACTS_DIR = os.path.join(os.path.dirname(__file__), "..", "app", "ml_artifacts")

# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def svc():
    from app.services.xgboost_service import XGBoostService
    XGBoostService._instance = None  # reset singleton for clean test
    return XGBoostService.get_instance(ARTIFACTS_DIR)

def normal_features():
    return {
        "login_count": 4,
        "after_hours_logins": 0,
        "logoff_count": 4,
        "file_ops_count": 10,
        "exe_file_count": 0,
        "http_count": 50,
        "unique_urls": 20,
        "device_events": 0,
        "emails_sent": 5,
        "emails_after_hours": 0,
        "avg_attachments": 0.2,
        "session_ratio": 0.5,
        "after_hrs_ratio": 0.0,
    }

def suspicious_features():
    # High login_count (model's #2 feature 19.1%) + high device_events (#1 at 32.8%)
    # + high file_ops_count (#3 at 17.2%) — matches what the trained model actually flags
    return {
        "login_count": 12,
        "after_hours_logins": 8,
        "logoff_count": 10,
        "file_ops_count": 200,
        "exe_file_count": 15,
        "http_count": 5,
        "unique_urls": 3,
        "device_events": 12,
        "emails_sent": 40,
        "emails_after_hours": 30,
        "avg_attachments": 4.5,
        "session_ratio": 0.9,
        "after_hrs_ratio": 0.65,
    }

# ── Tests ─────────────────────────────────────────────────────────────────────

def test_model_loads(svc):
    """Model, scaler, and feature columns all loaded."""
    assert svc.is_loaded
    assert svc.model is not None
    assert svc.scaler is not None
    assert len(svc.feature_columns) == 13

def test_feature_columns(svc):
    """Exactly the 13 expected features are loaded."""
    expected = [
        "login_count", "after_hours_logins", "logoff_count", "file_ops_count",
        "exe_file_count", "http_count", "unique_urls", "device_events",
        "emails_sent", "emails_after_hours", "avg_attachments",
        "session_ratio", "after_hrs_ratio"
    ]
    assert svc.feature_columns == expected

def test_output_range(svc):
    """Score is always between 0.0 and 1.0."""
    score = svc.predict(normal_features())
    assert 0.0 <= score <= 1.0

def test_normal_user_low_score(svc):
    """Normal daily behaviour scores below 0.5."""
    score = svc.predict(normal_features())
    assert score < 0.5, f"Normal user scored {score:.4f} — expected < 0.5"

def test_suspicious_user_higher_score(svc):
    """Suspicious behaviour (USB, after-hours, mass email) scores higher than normal."""
    normal_score = svc.predict(normal_features())
    suspicious_score = svc.predict(suspicious_features())
    assert suspicious_score > normal_score, (
        f"Suspicious ({suspicious_score:.4f}) not higher than normal ({normal_score:.4f})"
    )

def test_missing_features_handled(svc):
    """Missing features default to 0.0 without crashing."""
    score = svc.predict({"login_count": 3})   # only 1 of 13 features provided
    assert 0.0 <= score <= 1.0

def test_zero_features(svc):
    """All-zero feature vector returns a valid score."""
    score = svc.predict({})
    assert 0.0 <= score <= 1.0

def test_extreme_values(svc):
    """Very large values don't crash the model."""
    extreme = {col: 99999.0 for col in svc.feature_columns}
    score = svc.predict(extreme)
    assert 0.0 <= score <= 1.0

def test_singleton(svc):
    """get_instance() returns the same object every time."""
    from app.services.xgboost_service import XGBoostService
    svc2 = XGBoostService.get_instance()
    assert svc is svc2
