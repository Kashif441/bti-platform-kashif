"""
backend/tests/test_alert_dispatch.py
Unit tests verifying M6 alert dispatch and auto-incident rules.
"""
import pytest
from app.services.alert_dispatcher import dispatch_alert
from app.models.alert import Alert
from app.models.incident import IncidentCase


def test_dispatch_rules_low(db_session):
    # Score 30 (< 40) -> No alert created
    alert = dispatch_alert(db_session, user_id=101, display_score=30, risk_band="LOW")
    assert alert is None


def test_dispatch_rules_medium(db_session):
    # Score 55 (40..59) -> Alert created with Slack only, NO incident
    alert = dispatch_alert(db_session, user_id=102, display_score=55, risk_band="MEDIUM")
    assert alert is not None
    assert alert.severity == "MEDIUM"
    assert "slack" in alert.channels_sent
    assert "email" not in alert.channels_sent

    # No incident case created
    inc = db_session.query(IncidentCase).filter(IncidentCase.user_id == 102).first()
    assert inc is None


def test_dispatch_rules_high_creates_incident(db_session):
    # Score 72 (60..79) -> Alert with Email + Slack AND auto incident case
    alert = dispatch_alert(db_session, user_id=103, display_score=72, risk_band="HIGH")
    assert alert is not None
    assert "email" in alert.channels_sent
    assert "slack" in alert.channels_sent

    inc = db_session.query(IncidentCase).filter(IncidentCase.user_id == 103).first()
    assert inc is not None
    assert inc.severity == "HIGH"
    assert inc.risk_score == 72
