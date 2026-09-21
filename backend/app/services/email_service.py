"""
app/services/email_service.py
Mock email service for BTI platform.
"""
import logging

logger = logging.getLogger(__name__)

def send_alert_email(to: str, alert_data):
    logger.info(f"Mock: Sending email to {to} for alert {alert_data.id}")
