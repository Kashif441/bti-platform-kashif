"""
M6 - Smart Alert Hub dispatcher.

Threshold rules (0-100 risk scale):
    risk >= 80  -> rich HTML email to the security admin + escalation check scheduled
    risk >= 90  -> email AND Slack immediately
    unacknowledged after ALERT_ESCALATION_MINUTES (10) -> Slack escalation (alert_escalation_worker)

Every dispatch / escalation / acknowledgment is written to audit_log via
audit_service.write_audit() immediately.

M4 stores raw_score_r on a 0-1 scale (R = aA + bB + cC + dD), the thresholds above are on
0-100, so to_percent() converts: values <= 1.0 are multiplied by 100, larger values are
taken as already being percentages.
"""
import logging
import smtplib
from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from html import escape
from typing import Any, Dict, List, Optional, Sequence, Union

import requests
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.alert import Alert, AlertChannelLog
from app.models.incident import IncidentCase
from app.models.risk import RiskScore
from app.models.user import User
from app.services import audit_service

logger = logging.getLogger("bti.alerts")

# ── Threshold constants ──────────────────────────────────────────────────────
EMAIL_THRESHOLD = 80.0
SLACK_THRESHOLD = 90.0
ESCALATION_MINUTES = settings.ALERT_ESCALATION_MINUTES  # 10 by default
ACTOR = "system:alert_dispatcher"


class ChannelNotConfigured(RuntimeError):
    """Raised by send_email()/send_slack() when credentials are missing."""


# ── Helpers ──────────────────────────────────────────────────────────────────
def to_percent(raw_score_r: float) -> float:
    """0-1 scores are scaled to 0-100; anything above 1 is assumed to be a percentage already."""
    value = float(raw_score_r)
    return round(value * 100.0 if value <= 1.0 else value, 2)


def severity_for(risk_percent: float) -> str:
    return "critical" if risk_percent >= SLACK_THRESHOLD else "high"


def alert_status(alert: Alert) -> str:
    if alert.acknowledged_at is not None:
        return "acknowledged"
    if alert.slack_sent_at is not None or alert.escalated_at is not None:
        return "escalated"
    return "unacknowledged"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _recipients() -> List[str]:
    return [r.strip() for r in settings.ALERT_EMAIL_TO.split(",") if r.strip()]


# ── Channels ─────────────────────────────────────────────────────────────────
def build_email_html(
    alert_id: Any,
    user_label: str,
    department: Optional[str],
    risk_percent: float,
    probability_p: Optional[float],
    explanation: Optional[str],
) -> str:
    """Rich HTML body. Every dynamic value is HTML-escaped."""
    critical = risk_percent >= SLACK_THRESHOLD
    colour = "#b91c1c" if critical else "#c2410c"
    label = "CRITICAL" if critical else "HIGH"
    reasons = "".join(
        f"<li style='margin:2px 0'>{escape(part.strip())}</li>"
        for part in (explanation or "").split(",")
        if part.strip()
    ) or "<li>No explanation available</li>"
    prob = f"{probability_p * 100:.0f}%" if probability_p is not None else "n/a"
    return f"""\
<html><body style="font-family:Arial,Helvetica,sans-serif;background:#f3f4f6;padding:16px">
<table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;overflow:hidden;margin:auto">
  <tr><td style="background:{colour};color:#fff;padding:16px 20px;font-size:18px;font-weight:bold">
    BTI Security Alert - {label} risk
  </td></tr>
  <tr><td style="padding:20px">
    <p style="margin:0 0 12px">A user's behaviour crossed the danger threshold.</p>
    <table cellpadding="6" style="font-size:14px">
      <tr><td><b>Alert</b></td><td>#{escape(str(alert_id))}</td></tr>
      <tr><td><b>User</b></td><td>{escape(user_label)}</td></tr>
      <tr><td><b>Department</b></td><td>{escape(department or 'Unknown')}</td></tr>
      <tr><td><b>Risk score</b></td><td style="color:{colour};font-weight:bold">{risk_percent:.0f} / 100</td></tr>
      <tr><td><b>P(Attack)</b></td><td>{escape(prob)}</td></tr>
    </table>
    <p style="margin:16px 0 4px"><b>Why was this flagged?</b></p>
    <ul style="margin:0;padding-left:20px;font-size:14px">{reasons}</ul>
    <p style="margin:20px 0 0">
      <a href="{escape(settings.ALERT_DASHBOARD_URL)}" style="background:{colour};color:#fff;padding:10px 16px;border-radius:4px;text-decoration:none">
        Review &amp; acknowledge
      </a>
    </p>
    <p style="font-size:12px;color:#6b7280;margin-top:20px">
      Unacknowledged alerts are escalated to Slack after {ESCALATION_MINUTES} minutes.
    </p>
  </td></tr>
</table></body></html>"""


def send_email(subject: str, html_body: str, text_body: str, recipients: Optional[Sequence[str]] = None) -> List[str]:
    """Send a multipart (text + HTML) email through SMTP. Returns the recipient list."""
    to_addrs = list(recipients) if recipients else _recipients()
    if not (settings.SMTP_USER and settings.SMTP_PASSWORD and to_addrs):
        raise ChannelNotConfigured("SMTP_USER / SMTP_PASSWORD / ALERT_EMAIL_TO are not configured")

    sender = settings.ALERT_EMAIL_FROM or settings.SMTP_USER
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = ", ".join(to_addrs)
    msg.attach(MIMEText(text_body, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    if settings.SMTP_PORT == 465:
        server: smtplib.SMTP = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15)
    else:
        server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15)
    try:
        if settings.SMTP_PORT != 465:
            server.starttls()
        server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.sendmail(sender, to_addrs, msg.as_string())
    finally:
        try:
            server.quit()
        except Exception:  # noqa: BLE001 - connection may already be closed
            pass
    return to_addrs


def send_slack(text: str, blocks: Optional[List[Dict[str, Any]]] = None) -> None:
    """Post to the #security-alerts incoming webhook."""
    if not settings.SLACK_WEBHOOK_URL:
        raise ChannelNotConfigured("SLACK_WEBHOOK_URL is not configured")
    payload: Dict[str, Any] = {"text": text}
    if blocks:
        payload["blocks"] = blocks
    resp = requests.post(settings.SLACK_WEBHOOK_URL, json=payload, timeout=10)
    resp.raise_for_status()


def _slack_payload(alert: Alert, user_label: str, escalation: bool) -> Dict[str, Any]:
    header = ":rotating_light: ESCALATION - alert unacknowledged" if escalation else ":warning: BTI security alert"
    text = f"{header} | #{alert.id} | {user_label} | risk {alert.risk_percent:.0f}/100"
    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": header[:150], "emoji": True}},
        {
            "type": "section",
            "fields": [
                {"type": "mrkdwn", "text": f"*User:*\n{user_label}"},
                {"type": "mrkdwn", "text": f"*Department:*\n{alert.department or 'Unknown'}"},
                {"type": "mrkdwn", "text": f"*Risk:*\n{alert.risk_percent:.0f} / 100 ({alert.severity})"},
                {"type": "mrkdwn", "text": f"*Alert:*\n#{alert.id}"},
            ],
        },
        {"type": "section", "text": {"type": "mrkdwn", "text": f"*Why:* {alert.explanation or 'n/a'}"}},
        {"type": "section", "text": {"type": "mrkdwn", "text": f"<{settings.ALERT_DASHBOARD_URL}|Open alert inbox>"}},
    ]
    return {"text": text, "blocks": blocks}


# ── Internal: run one channel, log it, audit it ──────────────────────────────
def _user_label(db: Session, alert: Alert) -> str:
    if alert.user_id.isdigit():
        user = db.get(User, int(alert.user_id))
        if user:
            return f"{user.full_name} ({user.email})"
    return f"user {alert.user_id}"


def _deliver(db: Session, alert: Alert, channel: str, trigger: str) -> bool:
    """Send on one channel, record AlertChannelLog + audit entry. Returns True when delivered."""
    label = _user_label(db, alert)
    status, error, recipient = "sent", None, None
    try:
        if channel == "email":
            subject = f"[BTI] {alert.severity.upper()} risk alert #{alert.id} - {label}"
            text_body = (
                f"BTI alert #{alert.id}\nUser: {label}\nDepartment: {alert.department or 'Unknown'}\n"
                f"Risk: {alert.risk_percent:.0f}/100\nReasons: {alert.explanation or 'n/a'}\n"
                f"Review: {settings.ALERT_DASHBOARD_URL}"
            )
            html_body = build_email_html(
                alert.id, label, alert.department, alert.risk_percent, alert.probability_p, alert.explanation
            )
            recipient = ", ".join(send_email(subject, html_body, text_body))
        else:
            payload = _slack_payload(alert, label, escalation=(trigger == "escalation"))
            send_slack(payload["text"], payload["blocks"])
            recipient = "#security-alerts"
    except ChannelNotConfigured as exc:
        status, error = "skipped", str(exc)
        logger.warning("Alert %s: %s channel skipped - %s", alert.id, channel, exc)
    except Exception as exc:  # noqa: BLE001 - network/SMTP errors must never break dispatch
        status, error = "failed", f"{type(exc).__name__}: {exc}"
        logger.error("Alert %s: %s channel failed - %s", alert.id, channel, error)

    db.add(AlertChannelLog(alert_id=alert.id, channel=channel, trigger=trigger,
                           status=status, recipient=recipient, error=error, created_at=_utcnow()))
    if channel == "slack" and status == "sent":
        alert.slack_sent_at = _utcnow()
    db.commit()

    action = {"threshold": "alert_dispatched", "escalation": "alert_escalated"}[trigger]
    audit_service.write_audit(
        db, ACTOR, action, "alert", alert.id,
        {
            "channel": channel,
            "delivery_status": status,
            "error": error,
            "user_id": alert.user_id,
            "risk_percent": alert.risk_percent,
            "severity": alert.severity,
            "risk_score_id": alert.risk_score_id,
        },
    )
    return status == "sent"


# ── Public API ───────────────────────────────────────────────────────────────
class DispatchResult:
    def __init__(self, alert: Optional[Alert], channels: List[str], scheduled_at: Optional[datetime], detail: str = ""):
        self.alert = alert
        self.channels = channels
        self.escalation_scheduled_at = scheduled_at
        self.detail = detail


def dispatch_alert(
    db: Session,
    risk_score_id: int,
    user_id: Union[int, str],
    raw_score_r: float,
    probability_p: Optional[float] = None,
    explanation: Optional[str] = None,
    shap_values: Optional[Dict[str, float]] = None,
) -> DispatchResult:
    """
    Evaluate thresholds for one computed risk score and notify accordingly.
    Idempotent per risk_score_id (pipeline retries return the existing alert).
    Raises LookupError when risk_score_id does not exist.
    """
    risk = db.get(RiskScore, risk_score_id)
    if risk is None:
        raise LookupError(f"risk_score {risk_score_id} not found")

    risk_percent = to_percent(raw_score_r)
    if risk_percent < EMAIL_THRESHOLD:
        return DispatchResult(None, [], None, f"risk {risk_percent:.0f} is below the alert threshold ({EMAIL_THRESHOLD:.0f})")

    existing = db.query(Alert).filter(Alert.risk_score_id == risk_score_id).first()
    if existing:
        return DispatchResult(existing, [], None, "alert already dispatched for this risk score")

    uid = str(user_id)
    department = None
    if uid.isdigit():
        user = db.get(User, int(uid))
        if user and user.department:
            department = user.department.name

    incident = (
        db.query(IncidentCase)
        .filter(IncidentCase.user_id == uid, IncidentCase.status.in_(["open", "investigating"]))
        .order_by(IncidentCase.id.desc())
        .first()
    )

    now = _utcnow()
    alert = Alert(
        risk_score_id=risk_score_id,
        incident_case_id=incident.id if incident else None,
        channel="email",
        sent_at=now,
        user_id=uid,
        department=department,
        risk_percent=risk_percent,
        probability_p=probability_p,
        severity=severity_for(risk_percent),
        explanation=explanation,
        shap_values=shap_values,
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)

    channels: List[str] = []
    if _deliver(db, alert, "email", "threshold"):
        channels.append("email")
    if risk_percent >= SLACK_THRESHOLD:
        if _deliver(db, alert, "slack", "threshold"):
            channels.append("slack")

    scheduled = None
    if alert.slack_sent_at is None:
        scheduled = now + timedelta(minutes=ESCALATION_MINUTES)
    db.refresh(alert)
    return DispatchResult(alert, channels, scheduled)


def escalate_overdue_alerts(db: Session, now: Optional[datetime] = None) -> List[Alert]:
    """
    Fire Slack for alerts that are unacknowledged and older than ESCALATION_MINUTES.
    Each alert is escalated at most once (escalated_at is set whatever the outcome).
    """
    now = now or _utcnow()
    cutoff = now - timedelta(minutes=ESCALATION_MINUTES)
    overdue = (
        db.query(Alert)
        .filter(
            Alert.acknowledged_at.is_(None),
            Alert.sent_at < cutoff,
            Alert.slack_sent_at.is_(None),
            Alert.escalated_at.is_(None),
            Alert.risk_percent >= EMAIL_THRESHOLD,
        )
        .order_by(Alert.sent_at.asc())
        .all()
    )
    for alert in overdue:
        _deliver(db, alert, "slack", "escalation")
        alert.escalated_at = _utcnow()
        db.commit()
    return overdue


def acknowledge_alert(db: Session, alert: Alert, acknowledged_by: Optional[int], note: Optional[str]) -> Alert:
    """Mark acknowledged (which cancels escalation, the worker skips acknowledged alerts) and audit it."""
    actor = "user:unknown"
    if acknowledged_by is not None:
        user = db.get(User, acknowledged_by)
        if user is None:
            raise LookupError(f"user {acknowledged_by} not found")
        actor = f"user:{user.email}"

    alert.acknowledged_at = _utcnow()
    alert.acknowledged_by = acknowledged_by
    alert.acknowledgment_note = note
    db.commit()
    db.refresh(alert)

    audit_service.write_audit(
        db, actor, "acknowledged", "alert", alert.id,
        {"note": note, "escalation_cancelled": alert.slack_sent_at is None, "risk_percent": alert.risk_percent},
    )
    return alert
