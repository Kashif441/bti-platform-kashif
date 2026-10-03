"""
app/services/alert_dispatcher.py
Multi-channel Alert Dispatcher — Email (SMTP) + Slack Webhook.

Usage:
    dispatcher = AlertDispatcher(db)
    result = dispatcher.dispatch(user_id="U123", signal_a=0.88)

Environment variables (add to .env):
    ALERT_EMAIL_SMTP_HOST       e.g. smtp.gmail.com
    ALERT_EMAIL_SMTP_PORT       e.g. 587
    ALERT_EMAIL_USERNAME        SMTP username / from address
    ALERT_EMAIL_PASSWORD        SMTP password / app password
    ALERT_EMAIL_DEFAULT_TO      default SOC analyst email
    ALERT_SLACK_WEBHOOK_URL     incoming webhook URL
    ALERT_SLACK_DEFAULT_CHANNEL e.g. #soc-alerts

Destination: backend/app/services/alert_dispatcher.py
"""

from __future__ import annotations

import logging
import os
import smtplib
import textwrap
from datetime import datetime
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

import requests
from sqlalchemy.orm import Session

from app.models.alert import Alert, AlertChannelLog, AlertChannel, AlertStatus
from app.schemas.alert import AlertDispatchResponse, ChannelLogOut

logger = logging.getLogger(__name__)

# ── Risk thresholds ───────────────────────────────────────────────────────────
RISK_BANDS = [
    (0.75, "CRITICAL"),
    (0.55, "HIGH"),
    (0.35, "MEDIUM"),
    (0.0,  "LOW"),
]


def _band_from_score(score: float) -> str:
    for threshold, band in RISK_BANDS:
        if score >= threshold:
            return band
    return "LOW"


# ── HTML email template ───────────────────────────────────────────────────────
_EMAIL_HTML_TEMPLATE = """\
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>BTI Security Alert</title></head>
<body style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px;">
  <div style="max-width:600px;margin:auto;background:#fff;border-radius:8px;overflow:hidden;
              box-shadow:0 2px 8px rgba(0,0,0,.1);">
    <div style="background:{header_color};padding:24px 32px;">
      <h1 style="color:#fff;margin:0;font-size:22px;">⚠ BTI Insider Threat Alert</h1>
    </div>
    <div style="padding:32px;">
      <p style="font-size:16px;color:#333;">
        A <strong style="color:{band_color};">{risk_band}</strong> anomaly has been detected.
      </p>
      <table style="width:100%;border-collapse:collapse;margin-top:16px;">
        <tr>
          <td style="padding:8px;border:1px solid #ddd;background:#f9f9f9;font-weight:bold;">User ID</td>
          <td style="padding:8px;border:1px solid #ddd;">{user_id}</td>
        </tr>
        <tr>
          <td style="padding:8px;border:1px solid #ddd;background:#f9f9f9;font-weight:bold;">Signal A Score</td>
          <td style="padding:8px;border:1px solid #ddd;">{signal_a:.4f}</td>
        </tr>
        <tr>
          <td style="padding:8px;border:1px solid #ddd;background:#f9f9f9;font-weight:bold;">Risk Band</td>
          <td style="padding:8px;border:1px solid #ddd;color:{band_color};font-weight:bold;">{risk_band}</td>
        </tr>
        <tr>
          <td style="padding:8px;border:1px solid #ddd;background:#f9f9f9;font-weight:bold;">Alert ID</td>
          <td style="padding:8px;border:1px solid #ddd;">{alert_id}</td>
        </tr>
        <tr>
          <td style="padding:8px;border:1px solid #ddd;background:#f9f9f9;font-weight:bold;">Detected At</td>
          <td style="padding:8px;border:1px solid #ddd;">{timestamp}</td>
        </tr>
      </table>
      <p style="margin-top:24px;color:#666;font-size:13px;">
        Please review the BTI dashboard for full forensic timeline and incident details.
        This alert was generated automatically by the BTI Insider Threat Detection Platform.
      </p>
    </div>
  </div>
</body>
</html>
"""

_BAND_COLORS = {
    "CRITICAL": ("#c0392b", "#c0392b"),
    "HIGH":     ("#e67e22", "#e67e22"),
    "MEDIUM":   ("#f39c12", "#f39c12"),
    "LOW":      ("#27ae60", "#27ae60"),
}


class AlertDispatcher:
    """
    Evaluates risk, creates an Alert record, fires notifications to each
    configured channel, and records per-channel success/failure.
    """

    def __init__(self, db: Session) -> None:
        self.db = db
        # SMTP config
        self.smtp_host = os.getenv("ALERT_EMAIL_SMTP_HOST", "smtp.gmail.com")
        self.smtp_port = int(os.getenv("ALERT_EMAIL_SMTP_PORT", "587"))
        self.smtp_user = os.getenv("ALERT_EMAIL_USERNAME", "")
        self.smtp_pass = os.getenv("ALERT_EMAIL_PASSWORD", "")
        self.default_to = os.getenv("ALERT_EMAIL_DEFAULT_TO", "soc@example.com")
        # Slack config — treat placeholder values as unconfigured
        _raw_webhook = os.getenv("ALERT_SLACK_WEBHOOK_URL", "")
        self.slack_webhook = _raw_webhook if (
            _raw_webhook and
            "XXXX" not in _raw_webhook and
            "hooks.slack.com/services/" in _raw_webhook
        ) else ""
        self.slack_channel = os.getenv("ALERT_SLACK_DEFAULT_CHANNEL", "#soc-alerts")

    # ─────────────────────────────────────────────────────────────────────────
    # Public API
    # ─────────────────────────────────────────────────────────────────────────

    def dispatch(
        self,
        user_id: str,
        signal_a: float,
        incident_id: Optional[int] = None,
        email_override: Optional[str] = None,
        slack_override: Optional[str] = None,
        risk_score: Optional[float] = None,
        event_type: str = "",
        hostname: str = "",
    ) -> AlertDispatchResponse:
        risk_band = _band_from_score(signal_a)
        message = self._build_message(user_id, signal_a, risk_band, event_type, hostname)
        
        # Calculate display score for frontend (0-100)
        display_score = risk_score if risk_score is not None else round(signal_a * 100, 2)

        # ── Create master alert record ────────────────────────────────────
        alert = Alert(
            user_id=user_id,
            incident_id=incident_id,
            signal_a=signal_a,
            risk_score=display_score,
            risk_band=risk_band,
            message=message,
            status=AlertStatus.pending,
            created_at=datetime.utcnow(),
        )
        self.db.add(alert)
        self.db.flush()   # get alert.id before inserting channel logs

        channel_logs: list[AlertChannelLog] = []

        # ── Dispatch by band ──────────────────────────────────────────────
        if risk_band in ("CRITICAL", "HIGH"):
            # Only send email once per user — skip if already sent successfully
            already_emailed = (
                self.db.query(AlertChannelLog)
                .join(Alert, Alert.id == AlertChannelLog.alert_id)
                .filter(
                    Alert.user_id == user_id,
                    AlertChannelLog.channel == AlertChannel.email,
                    AlertChannelLog.success == True,
                )
                .first()
            )
            if already_emailed:
                logger.info("Email already sent for user %s — skipping", user_id)
                suppressed = AlertChannelLog(
                    alert_id=alert.id,
                    channel=AlertChannel.email,
                    recipient=self.default_to,
                    success=True,
                    error_message="Suppressed: email already sent for this user",
                    attempted_at=datetime.utcnow(),
                )
                self.db.add(suppressed)
                channel_logs.append(suppressed)
            else:
                channel_logs.append(
                    self._send_email(
                        alert, email_override or self.default_to, signal_a, risk_band
                    )
                )
            channel_logs.append(
                self._send_slack(
                    alert, slack_override or self.slack_channel, signal_a, risk_band
                )
            )
        elif risk_band == "MEDIUM":
            if self.slack_webhook:
                channel_logs.append(
                    self._send_slack(
                        alert, slack_override or self.slack_channel, signal_a, risk_band
                    )
                )
            else:
                # Slack not configured — fall back to dashboard
                channel_logs.append(self._log_dashboard(alert))
        else:
            # LOW — dashboard only, no external notification
            channel_logs.append(
                self._log_dashboard(alert)
            )

        # ── Auto-create incident for HIGH/CRITICAL if none exists ────────
        if risk_band in ("CRITICAL", "HIGH") and risk_score is not None and risk_score >= 50:
            try:
                from app.models.incident import IncidentCase, IncidentStatus
                import uuid
                existing = (
                    self.db.query(IncidentCase)
                    .filter(IncidentCase.user_id == user_id)
                    .filter(IncidentCase.status.notin_(["resolved", "dismissed"]))
                    .first()
                )
                if not existing:
                    sev_map = {"CRITICAL": "CRITICAL", "HIGH": "HIGH", "MEDIUM": "MEDIUM", "LOW": "LOW"}
                    inc = IncidentCase(
                        case_number=f"INC-{uuid.uuid4().hex[:8].upper()}",
                        user_id=user_id,
                        risk_score=float(risk_score),
                        severity=sev_map.get(risk_band, "HIGH"),
                        status=IncidentStatus.OPEN.value,
                        assigned_to="SOC Analyst",
                        summary=f"Auto-generated incident: {risk_band} anomaly detected for '{user_id}'. Signal A={signal_a:.4f}.",
                    )
                    self.db.add(inc)
                    self.db.flush()
                    alert.incident_id = inc.id
                    logger.info("Auto-created incident %s for user %s (score=%.1f)", inc.case_number, user_id, risk_score)
            except Exception as inc_err:
                logger.warning("Auto-incident creation failed for %s: %s", user_id, inc_err)

        # ── Update master status ──────────────────────────────────────────
        succeeded = sum(1 for cl in channel_logs if cl.success)
        alert.status = AlertStatus.sent if succeeded else AlertStatus.failed
        self.db.add(alert)
        self.db.commit()
        self.db.refresh(alert)

        logger.info(
            "Alert dispatched: id=%d user=%s band=%s sent=%d/%d",
            alert.id, user_id, risk_band, succeeded, len(channel_logs),
        )

        return AlertDispatchResponse(
            alert_id=alert.id,
            user_id=user_id,
            risk_band=risk_band,
            channels_attempted=len(channel_logs),
            channels_succeeded=succeeded,
            logs=[
                ChannelLogOut(
                    channel=cl.channel.value,
                    recipient=cl.recipient,
                    success=cl.success,
                    error_message=cl.error_message,
                    attempted_at=cl.attempted_at,
                )
                for cl in channel_logs
            ],
        )

    # ─────────────────────────────────────────────────────────────────────────
    # Private helpers
    # ─────────────────────────────────────────────────────────────────────────

    def _build_message(
        self,
        user_id: str,
        signal_a: float,
        risk_band: str,
        event_type: str = "",
        hostname: str = "",
    ) -> str:
        EVENT_LABELS = {
            "usb_device":       "🔌 USB Device Alert",
            "file_access":      "📁 File Access Alert",
            "vpn_connection":   "🔐 Login / VPN Alert",
            "code_commit":      "🦊 Code Repository Alert",
            "email_activity":   "📧 Email Activity Alert",
            "system_activity":  "💻 System Activity Alert",
            "gdrive":           "☁️  Cloud Storage Alert",
            "slack":            "💬 Collaboration Alert",
            "jira":             "🎫 Project Activity Alert",
        }
        label = EVENT_LABELS.get(event_type, "⚠️  Anomaly Detected")
        pc_info = f" on {hostname}" if hostname else ""
        return (
            f"{label} — {risk_band} risk for user '{user_id}'{pc_info}. "
            f"Signal A = {signal_a:.4f}."
        )

    def _send_email(
        self,
        alert: Alert,
        recipient: str,
        signal_a: float,
        risk_band: str,
    ) -> AlertChannelLog:
        """Send HTML alert email via SMTP."""
        log = AlertChannelLog(
            alert_id=alert.id,
            channel=AlertChannel.email,
            recipient=recipient,
            attempted_at=datetime.utcnow(),
        )
        header_color, band_color = _BAND_COLORS.get(risk_band, ("#333", "#333"))
        html_body = _EMAIL_HTML_TEMPLATE.format(
            user_id=alert.user_id,
            signal_a=signal_a,
            risk_band=risk_band,
            alert_id=alert.id,
            timestamp=datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S UTC"),
            header_color=header_color,
            band_color=band_color,
        )
        try:
            msg = MIMEMultipart("alternative")
            msg["Subject"] = f"[BTI] {risk_band} Alert — User {alert.user_id}"
            msg["From"] = self.smtp_user
            msg["To"] = recipient
            msg.attach(MIMEText(html_body, "html"))

            with smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=10) as server:
                server.ehlo()
                server.starttls()
                if self.smtp_user and self.smtp_pass:
                    server.login(self.smtp_user, self.smtp_pass)
                server.sendmail(self.smtp_user, recipient, msg.as_string())

            log.success = True
            logger.info("Email sent to %s for alert %d", recipient, alert.id)
        except Exception as exc:
            log.success = False
            log.error_message = str(exc)
            logger.error("Email failed for alert %d: %s", alert.id, exc)

        self.db.add(log)
        return log

    def _send_slack(
        self,
        alert: Alert,
        channel: str,
        signal_a: float,
        risk_band: str,
    ) -> AlertChannelLog:
        """Send Slack notification via incoming webhook."""
        log = AlertChannelLog(
            alert_id=alert.id,
            channel=AlertChannel.slack,
            recipient=channel,
            attempted_at=datetime.utcnow(),
        )
        _, band_color_hex = _BAND_COLORS.get(risk_band, ("#333", "#333"))
        slack_payload = {
            "channel": channel,
            "attachments": [
                {
                    "color": band_color_hex,
                    "title": f":warning: BTI {risk_band} Alert",
                    "fields": [
                        {"title": "User ID",     "value": alert.user_id, "short": True},
                        {"title": "Risk Band",   "value": risk_band,      "short": True},
                        {"title": "Signal A",    "value": f"{signal_a:.4f}", "short": True},
                        {"title": "Alert ID",    "value": str(alert.id),  "short": True},
                        {"title": "Detected At", "value": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"), "short": False},
                    ],
                    "footer": "BTI Insider Threat Detection Platform",
                }
            ],
        }
        try:
            if not self.slack_webhook:
                raise ValueError("ALERT_SLACK_WEBHOOK_URL not configured in .env")
            resp = requests.post(self.slack_webhook, json=slack_payload, timeout=10)
            resp.raise_for_status()
            log.success = True
            logger.info("Slack notification sent to %s for alert %d", channel, alert.id)
        except Exception as exc:
            log.success = False
            log.error_message = str(exc)
            logger.error("Slack failed for alert %d: %s", alert.id, exc)

        self.db.add(log)
        return log

    def _log_dashboard(self, alert: Alert) -> AlertChannelLog:
        """LOW band — no external notification, just dashboard record."""
        log = AlertChannelLog(
            alert_id=alert.id,
            channel=AlertChannel.dashboard,
            recipient="dashboard",
            success=True,
            attempted_at=datetime.utcnow(),
        )
        self.db.add(log)
        return log
