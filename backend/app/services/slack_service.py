"""
app/services/slack_service.py
Mock slack service for BTI platform.
"""
import logging

logger = logging.getLogger(__name__)

def send_slack_alert(channel: str, alert_data):
    logger.info(f"Mock: Sending slack alert to {channel} for alert {alert_data.id}")
