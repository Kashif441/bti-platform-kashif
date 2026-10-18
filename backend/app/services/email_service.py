"""
app/services/email_service.py
Centralised SMTP email sender used by invite, approval, and vault notifications.
"""
import smtplib
import logging
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

from app.core.config import settings

logger = logging.getLogger(__name__)


def _send(to: str, subject: str, html: str) -> bool:
    if not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        logger.warning("SMTP not configured — skipping email to %s: %s", to, subject)
        return False
    try:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_USER
        msg["To"] = to
        msg.attach(MIMEText(html, "html"))
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT) as server:
            server.ehlo()
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.sendmail(settings.SMTP_USER, to, msg.as_string())
        logger.info("Email sent to %s: %s", to, subject)
        return True
    except Exception as e:
        logger.error("Failed to send email to %s: %s", to, e)
        return False


def send_invite_email(to: str, full_name: str, token: str) -> bool:
    link = f"{settings.FRONTEND_URL}/set-password?token={token}"
    html = f"""
    <h2>Welcome to BTI Platform</h2>
    <p>Hi {full_name},</p>
    <p>Your account has been created. Please click the link below to set your password.
    This link expires in <strong>24 hours</strong>.</p>
    <p><a href="{link}" style="background:#3b82f6;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;">
    Set My Password</a></p>
    <p>If you did not expect this email, please contact your IT Head.</p>
    """
    return _send(to, "BTI Platform — Set Your Password", html)


def send_approval_notification_to_admin(admin_email: str, user_name: str, user_email: str) -> bool:
    link = f"{settings.FRONTEND_URL}/manage/users"
    html = f"""
    <h2>New Account Pending Approval</h2>
    <p><strong>{user_name}</strong> ({user_email}) has set their password and is waiting for admin approval.</p>
    <p><a href="{link}" style="background:#3b82f6;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;">
    Review Pending Accounts</a></p>
    """
    return _send(admin_email, "BTI Platform — Account Pending Approval", html)


def send_account_approved_email(to: str, full_name: str) -> bool:
    link = f"{settings.FRONTEND_URL}/login"
    html = f"""
    <h2>Account Approved</h2>
    <p>Hi {full_name},</p>
    <p>Your BTI Platform account has been approved. You can now log in.</p>
    <p><a href="{link}" style="background:#22c55e;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;">
    Log In Now</a></p>
    """
    return _send(to, "BTI Platform — Account Approved", html)


def send_vault_access_notification(to: str, full_name: str, ip: str = "unknown") -> bool:
    html = f"""
    <h2>Vault Access Alert</h2>
    <p>Hi {full_name},</p>
    <p>Your secure vault was accessed on the BTI Platform.</p>
    <ul>
        <li><strong>IP Address:</strong> {ip}</li>
        <li><strong>Time:</strong> now</li>
    </ul>
    <p>If this was not you, contact your IT Head immediately.</p>
    """
    return _send(to, "BTI Platform — Your Vault Was Accessed", html)


def send_suspension_alert_to_it_head(it_head_email: str, user_name: str, user_email: str,
                                      reason: str, minutes: int) -> bool:
    link = f"{settings.FRONTEND_URL}/manage/users"
    html = f"""
    <h2>⚠️ High Risk Alert — Action Required</h2>
    <p>User <strong>{user_name}</strong> ({user_email}) has been flagged as HIGH/CRITICAL risk.</p>
    <p><strong>Reason:</strong> {reason}</p>
    <p>You have <strong>{minutes} minutes</strong> to manually suspend this account.
    If no action is taken, the system will auto-suspend the account.</p>
    <p><a href="{link}" style="background:#ef4444;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;">
    Suspend Now</a></p>
    """
    return _send(it_head_email, f"BTI — Suspend Action Required: {user_name}", html)


def send_reactivation_request_to_it_head(it_head_email: str, user_name: str, user_email: str) -> bool:
    link = f"{settings.FRONTEND_URL}/manage/users"
    html = f"""
    <h2>Re-activation Request</h2>
    <p>Suspended user <strong>{user_name}</strong> ({user_email}) has passed the security challenge
    and is requesting account re-activation.</p>
    <p><a href="{link}" style="background:#3b82f6;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;">
    Review Request</a></p>
    """
    return _send(it_head_email, f"BTI — Re-activation Request: {user_name}", html)


def send_retrain_notification(result: dict) -> bool:
    """Email all admins after a retraining run."""
    from app.core.database import SessionLocal
    from app.models.user import User, UserRole, AccountStatus
    db = SessionLocal()
    try:
        admins = db.query(User).filter(
            User.role == UserRole.admin,
            User.account_status == AccountStatus.active,
        ).all()
        admin_emails = [a.email for a in admins if a.email]
    finally:
        db.close()

    if not admin_emails:
        return False

    status   = result.get("status", "unknown")
    promoted = result.get("promoted", False)
    icon     = "✅" if promoted else ("❌" if status == "rejected" else "⚠️")
    xgb_b    = result.get("xgb_auroc_before")
    xgb_a    = result.get("xgb_auroc_after")
    lstm_b   = result.get("lstm_auroc_before")
    lstm_a   = result.get("lstm_auroc_after")

    html = f"""
    <h2>{icon} BTI Model Retraining — {status.upper()}</h2>
    <table border="1" cellpadding="6" style="border-collapse:collapse">
      <tr><th>Model</th><th>AUROC Before</th><th>AUROC After</th><th>Change</th></tr>
      <tr>
        <td>XGBoost</td>
        <td>{xgb_b:.4f if xgb_b else 'N/A'}</td>
        <td>{xgb_a:.4f if xgb_a else 'N/A'}</td>
        <td>{f'{xgb_a - xgb_b:+.4f}' if xgb_b and xgb_a else 'N/A'}</td>
      </tr>
      <tr>
        <td>LSTM</td>
        <td>{lstm_b:.4f if lstm_b else 'N/A'}</td>
        <td>{lstm_a:.4f if lstm_a else 'N/A'}</td>
        <td>{f'{lstm_a - lstm_b:+.4f}' if lstm_b and lstm_a else 'N/A'}</td>
      </tr>
    </table>
    <p><b>Training data:</b> {result.get('cert_rows', 0):,} CERT rows + {result.get('real_rows', 0):,} real event rows</p>
    {'<p style="color:green"><b>New model deployed to production.</b></p>' if promoted else ''}
    {f'<p style="color:red">Reason: {result.get("rejection_reason", "")}</p>' if not promoted else ''}
    """
    subject = f"BTI Retraining {icon} — {status.upper()}"
    ok = False
    for email in admin_emails:
        ok = _send(email, subject, html) or ok
    return ok


def send_heartbeat_alert(it_head_email: str, admin_email: str, user_name: str, user_email: str) -> bool:
    html = f"""
    <h2>🚨 Agent Heartbeat Stopped</h2>
    <p>The monitoring agent on <strong>{user_name}</strong>'s ({user_email}) machine has stopped sending heartbeats.</p>
    <p>This may indicate the agent was intentionally killed. The user's account has been flagged as suspicious.</p>
    <p>Please review immediately.</p>
    """
    ok1 = _send(it_head_email, f"BTI — Agent Down: {user_name}", html)
    ok2 = _send(admin_email, f"BTI — Agent Down: {user_name}", html)
    return ok1 or ok2
