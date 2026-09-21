"""
backend/tests/test_zara_scenario.py
End-to-End simulation of Zara's insider threat scenario:
VPN login at 2 AM -> Payroll DB download -> Critical Risk Score (97) -> Incident Created.
"""
import pytest
from app.services.risk_engine import fuse_signals, sigmoid_transform, to_display_score, classify_band
from app.services.alert_dispatcher import auto_create_incident
from app.models.alert import Alert


def test_zara_threat_scenario(db_session):
    # 1. Zara's signals
    signal_a = 0.92   # Anomaly: bulk download at 2 AM
    signal_b = 0.85   # Deviation: 20x above normal download volume
    signal_c = 0.60   # Context: off-hours (0.15) + new device (0.20) + privileged user (0.25)
    signal_d = 1.00   # Crown Jewel: Payroll Asset (TIER1)

    # 2. Risk Engine Fusion
    raw_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
    prob_p = sigmoid_transform(raw_r)
    display_score = to_display_score(prob_p)
    risk_band = classify_band(display_score)

    assert display_score == 97
    assert risk_band == "CRITICAL"

    # 3. Incident Auto-Creation Trigger
    alert = Alert(
        user_id="zara_ahmed",
        severity="CRITICAL",
        risk_score=display_score,
        title="BTI CRITICAL Threat Alert: User zara_ahmed",
        status="pending"
    )
    db_session.add(alert)
    db_session.commit()

    incident = auto_create_incident(db_session, alert)
    assert incident.case_number.startswith("INC-")
    assert incident.risk_score == 97
    assert incident.severity == "CRITICAL"
