"""
Shared fixtures for the M6 / M7 test suites.

Tests run on an in-memory SQLite database (no PostgreSQL needed), except the tests marked
`postgres`, which verify the database-level immutability of audit_log and need a migrated
PostgreSQL database:

    set TEST_DATABASE_URL=postgresql://bti_app:bti_secret_123@localhost:5433/bti   (Windows cmd)
    pytest tests/test_audit_foundation.py
"""
import os
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  (registers audit/alert/incident tables)
from app.models import anomaly, risk, user  # noqa: F401
from app.core.database import Base, get_db
from app.api.v1.endpoints import alerts as alerts_endpoints
from app.api.v1.endpoints import audit as audit_endpoints
from app.models.alert import Alert
from app.models.risk import RiskScore
from app.models.user import Department, User, UserRole
from app.services import alert_dispatcher


@pytest.fixture()
def engine():
    eng = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    # Only the tables M6/M7 touch (other modules use PostgreSQL-only types such as JSONB).
    names = ["departments", "users", "risk_scores", "incident_cases", "audit_log", "alerts", "alert_channel_log"]
    Base.metadata.create_all(eng, tables=[Base.metadata.tables[n] for n in names])
    yield eng
    eng.dispose()


@pytest.fixture()
def db_session(engine):
    Session = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    session = Session()
    yield session
    session.close()


@pytest.fixture()
def client(engine):
    Session = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    app = FastAPI()
    app.include_router(audit_endpoints.router, prefix="/api/v1/audit")
    app.include_router(alerts_endpoints.router, prefix="/api/v1/alerts")

    def override_get_db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app)


@pytest.fixture()
def pg_session():
    """Session on a real, migrated PostgreSQL database (skipped when TEST_DATABASE_URL is unset)."""
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL not set - PostgreSQL immutability tests skipped")
    eng = create_engine(url)
    session = sessionmaker(bind=eng)()
    yield session
    session.close()
    eng.dispose()


# ── Data helpers ─────────────────────────────────────────────────────────────
@pytest.fixture()
def make_user(db_session):
    def _make(name="Test User", dept="Finance", role=UserRole.analyst, email=None):
        d = db_session.query(Department).filter_by(name=dept).first()
        if d is None:
            d = Department(name=dept)
            db_session.add(d)
            db_session.flush()
        u = User(full_name=name, email=email or f"{name.split()[0].lower()}@test.local",
                 hashed_password="x", department_id=d.id, role=role)
        db_session.add(u)
        db_session.commit()
        return u
    return _make


@pytest.fixture()
def make_risk(db_session):
    def _make(user_id, r):
        row = RiskScore(user_id=str(user_id), signal_a=r, signal_b=r, signal_c=0.2, signal_d=0.5,
                        raw_score_r=r, risk_band="CRITICAL" if r >= 0.8 else "LOW",
                        computed_at=datetime.utcnow())
        db_session.add(row)
        db_session.commit()
        return row
    return _make


@pytest.fixture()
def channels(monkeypatch):
    """Replace real SMTP/Slack with recorders."""
    calls = {"email": [], "slack": [], "fail_slack": False}

    def fake_email(subject, html_body, text_body, recipients=None):
        calls["email"].append({"subject": subject, "html": html_body})
        return ["security@test.local"]

    def fake_slack(text, blocks=None):
        if calls["fail_slack"]:
            raise RuntimeError("slack down")
        calls["slack"].append(text)

    monkeypatch.setattr(alert_dispatcher, "send_email", fake_email)
    monkeypatch.setattr(alert_dispatcher, "send_slack", fake_slack)
    return calls


@pytest.fixture()
def utcnow():
    return lambda **kw: datetime.now(timezone.utc) - timedelta(**kw)
