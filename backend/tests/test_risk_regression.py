"""
backend/tests/test_risk_regression.py
M4 & M4.2 Mathematical Regression & Calibration Test Suite.
Validates exact formulas:
  R = 0.40A + 0.35B + 0.15C + 0.10D
  P = 1 / (1 + exp(-4.0 * (R - 0.50)))
  display_score = round(P * 100)
"""
import pytest
import math
from app.services.risk_engine import (
    fuse_signals,
    sigmoid_transform,
    to_display_score,
    classify_band,
    compute_context_score
)


def test_proposal_worked_example_fusion():
    """
    Test 1: Standard fusion calculation:
    Signal A = 0.92, B = 0.85, C = 0.70, D = 1.00
    Weights: alpha=0.40, beta=0.35, gamma=0.15, delta=0.10
    Expected R = 0.40(0.92) + 0.35(0.85) + 0.15(0.70) + 0.10(1.00) = 0.8705
    """
    r = fuse_signals(0.92, 0.85, 0.70, 1.00)
    assert pytest.approx(r, 0.001) == 0.8705


def test_zara_scenario_calibration():
    """
    Test 2: Zara Ahmed Flagship Insider Threat Scenario:
    Signal A = 0.92, B = 0.85, C = 0.60, D = 1.00
    Raw R = 0.40(0.92) + 0.35(0.85) + 0.15(0.60) + 0.10(1.00) = 0.8555
    Sigmoid P = 1 / (1 + exp(-4.0 * (0.8555 - 0.50))) = 1 / (1 + exp(-1.422)) ≈ 0.9740
    Display Score = 97
    Risk Band = CRITICAL (>= 80)
    """
    raw_r = fuse_signals(0.92, 0.85, 0.60, 1.00)
    assert pytest.approx(raw_r, 0.001) == 0.8555

    prob_p = sigmoid_transform(raw_r)
    assert pytest.approx(prob_p, 0.005) == 0.9740

    display_score = to_display_score(prob_p)
    assert display_score == 97

    band = classify_band(display_score)
    assert band == "CRITICAL"


def test_boundary_conditions_all_zeros():
    """
    Test 3: Zero Risk Boundary Condition:
    When all signals are 0.0, score must be LOW.
    """
    r_zero = fuse_signals(0.0, 0.0, 0.0, 0.0)
    assert r_zero == 0.0

    p_zero = sigmoid_transform(r_zero)
    score_zero = to_display_score(p_zero)
    band_zero = classify_band(score_zero)

    assert score_zero <= 20
    assert band_zero == "LOW"


def test_boundary_conditions_all_ones():
    """
    Test 4: Maximum Threat Boundary Condition:
    When all signals are 1.0, score must be CRITICAL (100 or 99).
    """
    r_max = fuse_signals(1.0, 1.0, 1.0, 1.0)
    assert pytest.approx(r_max, 0.001) == 1.0

    p_max = sigmoid_transform(r_max)
    score_max = to_display_score(p_max)
    band_max = classify_band(score_max)

    assert score_max >= 95
    assert band_max == "CRITICAL"


def test_risk_band_thresholds():
    """
    Test 5: Risk Band Threshold Partitioning:
      0  - 39: LOW
      40 - 59: MEDIUM
      60 - 79: HIGH
      80 - 100: CRITICAL
    """
    assert classify_band(0) == "LOW"
    assert classify_band(39) == "LOW"
    assert classify_band(40) == "MEDIUM"
    assert classify_band(59) == "MEDIUM"
    assert classify_band(60) == "HIGH"
    assert classify_band(79) == "HIGH"
    assert classify_band(80) == "CRITICAL"
    assert classify_band(100) == "CRITICAL"



def test_signal_c_context_engine():
    """
    Test 6: Signal C Contextual Weight Matrix:
    3 active indicators (0.20 each) = 0.60
    """
    indicators = {
        "is_privileged_user": True,
        "is_after_hours_access": True,
        "has_policy_violation_flag": True,
        "is_termination_period": False,
        "has_recent_data_exfil_alert": False,
    }
    c_score = compute_context_score(indicators)
    assert pytest.approx(c_score, 0.001) == 0.60
