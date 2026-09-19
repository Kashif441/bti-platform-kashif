import pytest
import numpy as np
from app.services.risk_engine import (
    sigmoid_transform,
    to_display_score,
    classify_band,
    fuse_signals
)
from app.services.shap_explainer import (
    explain_isolation_forest,
    explain_lstm,
    format_top5,
    FEATURE_NAMES
)


def test_worked_example_sigmoid():
    r = 0.863
    p = sigmoid_transform(r, scale=10.0, shift=0.5)
    assert abs(p - 0.974) < 0.005, f"Expected ~0.974, got {p}"

    score = to_display_score(p)
    assert score == 97, f"Expected display score 97, got {score}"

    band = classify_band(score)
    assert band == "CRITICAL"


def test_sigmoid_boundary_conditions():
    p_mid = sigmoid_transform(0.50)
    assert p_mid == 0.50
    assert to_display_score(p_mid) == 50
    assert classify_band(50) == "MEDIUM"

    p_min = sigmoid_transform(0.0)
    assert p_min < 0.01
    assert classify_band(to_display_score(p_min)) == "LOW"

    p_max = sigmoid_transform(1.0)
    assert p_max > 0.99
    assert classify_band(to_display_score(p_max)) == "CRITICAL"


def test_fuse_signals_integration():
    raw_r = fuse_signals(signal_a=0.92, signal_b=0.85, signal_c=0.70, signal_d=1.0)
    assert abs(raw_r - 0.8705) < 0.001
    p = sigmoid_transform(raw_r)
    assert p > 0.97
    score = to_display_score(p)
    assert score >= 97
    assert classify_band(score) == "CRITICAL"


def test_shap_format_top5():
    dummy_shap = np.zeros(15)
    dummy_shap[0] = 0.45
    dummy_shap[3] = 0.60
    dummy_shap[6] = -0.30

    top5 = format_top5(FEATURE_NAMES, dummy_shap)
    assert len(top5) == 5
    assert top5[0]["feature"] == "file_copy_count"
    assert top5[0]["direction"] == "increased_risk"
    assert top5[0]["shap_value"] == 0.60
    assert top5[1]["feature"] == "logon_count"
    assert top5[1]["direction"] == "increased_risk"
    assert top5[2]["feature"] == "http_upload_bytes"
    assert top5[2]["direction"] == "reduced_risk"
