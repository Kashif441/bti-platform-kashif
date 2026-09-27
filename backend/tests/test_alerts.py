"""M6 Smart Alert Hub tests: dispatcher thresholds, escalation, acknowledgment, API."""
from datetime import datetime, timedelta, timezone

import pytest

from app.models.alert import Alert
from app.models.audit import AuditLog
from app.models.user import UserRole
from app.services import alert_dispatcher as ad


def _dispatch(client, risk, user, r, **extra):
    body = {"risk_score_id": risk.id, "user_id": user.id, "raw_score_r": r, "probability_p": 0.9}
    body.update(extra)
    return client.post("/api/v1/alerts/dispatch", json=body)


def _actions(db, alert_id):
    db.expire_all()
    return [a.action for a in db.query(AuditLog).filter_by(entity_type="alert", entity_id=str(alert_id)).order_by(AuditLog.id)]


# ── helpers ───────────────────────────────────────────────────────────────────
def test_to_percent_scaling():
    assert ad.to_percent(0.82) == 82.0
    assert ad.to_percent(0.95) == 95.0
    assert ad.to_percent(82) == 82.0
    assert ad.to_percent(0.15) == 15.0


def test_email_html_escapes_input():
    html = ad.build_email_html(1, "<script>alert(1)</script>", "HR", 85, 0.9, "Off-hours login +35%, <b>x</b>")
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert "&lt;b&gt;" in html and "85 / 100" in html


# ── dispatch thresholds ───────────────────────────────────────────────────────
def test_below_threshold_creates_no_alert(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.79)
    body = _dispatch(client, r, u, 0.79).json()
    assert body["alert_id"] is None and body["channels_notified"] == []
    assert db_session.query(Alert).count() == 0
    assert channels["email"] == [] and channels["slack"] == []


def test_score_80_sends_email_only_and_schedules_escalation(client, db_session, make_user, make_risk, channels):
    u = make_user(dept="Finance"); r = make_risk(u.id, 0.82)
    resp = _dispatch(client, r, u, 0.82, explanation="Off-hours login +35%, Bulk file download +41%")
    body = resp.json()
    assert resp.status_code == 200
    assert body["channels_notified"] == ["email"]
    assert body["escalation_scheduled_at"] is not None
    assert len(channels["email"]) == 1 and channels["slack"] == []
    assert "Off-hours login +35%" in channels["email"][0]["html"]

    alert = db_session.get(Alert, body["alert_id"])
    assert alert.department == "Finance" and alert.risk_percent == 82.0 and alert.severity == "high"
    assert _actions(db_session, alert.id) == ["alert_dispatched"]       # audit written immediately


def test_score_90_sends_email_and_slack_immediately(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.95)
    body = _dispatch(client, r, u, 0.95).json()
    assert body["channels_notified"] == ["email", "slack"]
    assert body["escalation_scheduled_at"] is None
    assert len(channels["slack"]) == 1
    alert = db_session.get(Alert, body["alert_id"])
    assert alert.severity == "critical" and alert.slack_sent_at is not None
    assert _actions(db_session, alert.id) == ["alert_dispatched", "alert_dispatched"]


def test_scores_on_0_100_scale_are_accepted(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.9)
    assert _dispatch(client, r, u, 92).json()["channels_notified"] == ["email", "slack"]


def test_dispatch_is_idempotent_per_risk_score(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.85)
    first = _dispatch(client, r, u, 0.85).json()
    second = _dispatch(client, r, u, 0.85).json()
    assert second["alert_id"] == first["alert_id"] and second["channels_notified"] == []
    assert db_session.query(Alert).count() == 1 and len(channels["email"]) == 1


def test_dispatch_unknown_risk_score_404(client, make_user, channels):
    u = make_user()
    assert client.post("/api/v1/alerts/dispatch", json={
        "risk_score_id": 9999, "user_id": u.id, "raw_score_r": 0.9}).status_code == 404


def test_unconfigured_channels_are_logged_not_fatal(client, db_session, make_user, make_risk, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "SMTP_USER", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")
    monkeypatch.setattr(settings, "SLACK_WEBHOOK_URL", "")
    u = make_user(); r = make_risk(u.id, 0.95)
    resp = _dispatch(client, r, u, 0.95)
    assert resp.status_code == 200 and resp.json()["channels_notified"] == []
    detail = client.get(f"/api/v1/alerts/{resp.json()['alert_id']}").json()
    assert {(l["channel"], l["status"]) for l in detail["channel_logs"]} == {("email", "skipped"), ("slack", "skipped")}


# ── escalation ────────────────────────────────────────────────────────────────
def _alert_at(db, user, risk, minutes_ago, **kw):
    a = Alert(risk_score_id=risk.id, sent_at=datetime.now(timezone.utc) - timedelta(minutes=minutes_ago),
              user_id=str(user.id), department="Finance", risk_percent=kw.pop("risk_percent", 85.0),
              severity="high", **kw)
    db.add(a); db.commit()
    return a


def test_unacknowledged_alert_older_than_10_min_is_escalated(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.85)
    a = _alert_at(db_session, u, r, 12)
    body = client.post("/api/v1/alerts/escalate").json()
    assert body == {"count": 1, "escalated": [a.id]}
    assert len(channels["slack"]) == 1
    db_session.expire_all()
    assert db_session.get(Alert, a.id).slack_sent_at is not None
    assert "alert_escalated" in _actions(db_session, a.id)
    assert client.post("/api/v1/alerts/escalate").json()["count"] == 0       # only once


def test_recent_alert_not_escalated(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.85)
    _alert_at(db_session, u, r, 5)
    assert client.post("/api/v1/alerts/escalate").json()["count"] == 0
    assert channels["slack"] == []


def test_acknowledged_alert_not_escalated(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.85)
    _alert_at(db_session, u, r, 30, acknowledged_at=datetime.now(timezone.utc))
    assert client.post("/api/v1/alerts/escalate").json()["count"] == 0


def test_medium_alert_never_escalates(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.65)
    _alert_at(db_session, u, r, 60, risk_percent=65.0)
    assert client.post("/api/v1/alerts/escalate").json()["count"] == 0


def test_slack_failure_does_not_crash_escalation(client, db_session, make_user, make_risk, channels):
    channels["fail_slack"] = True
    u = make_user(); r = make_risk(u.id, 0.85)
    a = _alert_at(db_session, u, r, 15)
    assert client.post("/api/v1/alerts/escalate").json()["count"] == 1
    db_session.expire_all()
    a = db_session.get(Alert, a.id)
    assert a.slack_sent_at is None and a.escalated_at is not None
    assert client.post("/api/v1/alerts/escalate").json()["count"] == 0       # no retry storm


# ── acknowledge ───────────────────────────────────────────────────────────────
def test_acknowledge_cancels_escalation_and_audits(client, db_session, make_user, make_risk, channels):
    mgr = make_user("Bilal Ahmed", role=UserRole.manager)
    u = make_user("Zara Hussain"); r = make_risk(u.id, 0.85)
    a = _alert_at(db_session, u, r, 12)
    resp = client.post(f"/api/v1/alerts/{a.id}/acknowledge",
                       json={"note": "Legit late deploy", "acknowledged_by": mgr.id})
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "acknowledged" and body["acknowledged_by"] == mgr.id
    assert body["acknowledgment_note"] == "Legit late deploy"
    assert client.post("/api/v1/alerts/escalate").json()["count"] == 0
    assert channels["slack"] == []
    row = db_session.query(AuditLog).filter_by(action="acknowledged", entity_id=str(a.id)).one()
    assert row.actor == f"user:{mgr.email}" and row.detail["note"] == "Legit late deploy"


def test_acknowledge_twice_conflicts(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.85); a = _alert_at(db_session, u, r, 1)
    assert client.post(f"/api/v1/alerts/{a.id}/acknowledge", json={}).status_code == 200
    assert client.post(f"/api/v1/alerts/{a.id}/acknowledge", json={}).status_code == 409


def test_acknowledge_missing_alert_or_user(client, db_session, make_user, make_risk, channels):
    assert client.post("/api/v1/alerts/999/acknowledge", json={}).status_code == 404
    u = make_user(); r = make_risk(u.id, 0.85); a = _alert_at(db_session, u, r, 1)
    assert client.post(f"/api/v1/alerts/{a.id}/acknowledge", json={"acknowledged_by": 4242}).status_code == 404


# ── list / detail ─────────────────────────────────────────────────────────────
def test_list_filters_status_and_department(client, db_session, make_user, make_risk, channels):
    fin = make_user("Fin One", dept="Finance"); hr = make_user("Hr One", dept="HR")
    a1 = _alert_at(db_session, fin, make_risk(fin.id, 0.85), 1)
    a2 = _alert_at(db_session, hr, make_risk(hr.id, 0.85), 2)
    client.post(f"/api/v1/alerts/{a2.id}/acknowledge", json={})
    a2 = db_session.get(Alert, a2.id); a2.department = "HR"; db_session.commit()
    a1.department = "Finance"; db_session.commit()

    assert client.get("/api/v1/alerts").json()["total"] == 2
    un = client.get("/api/v1/alerts", params={"status": "unacknowledged"}).json()
    assert [i["id"] for i in un["items"]] == [a1.id]
    acked = client.get("/api/v1/alerts", params={"status": "acknowledged"}).json()
    assert [i["id"] for i in acked["items"]] == [a2.id]
    assert [i["id"] for i in client.get("/api/v1/alerts", params={"department": "HR"}).json()["items"]] == [a2.id]
    assert client.get("/api/v1/alerts", params={"status": "bogus"}).status_code == 422


def test_get_alert_detail_has_risk_logs_and_timeline(client, db_session, make_user, make_risk, channels):
    u = make_user(); r = make_risk(u.id, 0.95)
    aid = _dispatch(client, r, u, 0.95, explanation="Off-hours login +35%",
                    shap_values={"off_hours_login": 0.35}).json()["alert_id"]
    d = client.get(f"/api/v1/alerts/{aid}").json()
    assert d["risk_score_detail"]["raw_score_r"] == 0.95
    assert d["shap_values"] == {"off_hours_login": 0.35}
    assert d["user_name"] == u.full_name and d["status"] == "escalated"
    assert [l["channel"] for l in d["channel_logs"]] == ["email", "slack"]
    assert [t["action"] for t in d["timeline"]] == ["alert_dispatched", "alert_dispatched"]
    assert client.get("/api/v1/alerts/9999").status_code == 404


# ── worker ────────────────────────────────────────────────────────────────────
def test_worker_run_escalation_check(engine, db_session, make_user, make_risk, channels, monkeypatch):
    from sqlalchemy.orm import sessionmaker
    from app.workers import alert_escalation_worker as worker
    monkeypatch.setattr(worker, "SessionLocal", sessionmaker(bind=engine))
    u = make_user(); r = make_risk(u.id, 0.9)
    _alert_at(db_session, u, r, 11)
    assert worker.run_escalation_check() == 1
    assert len(channels["slack"]) == 1
