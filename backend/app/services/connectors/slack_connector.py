"""
app/services/connectors/slack_connector.py
Slack Workplace audit log connector.
Normalises Slack message and file events into BTI NormalizedEvent format.
"""
import logging
from datetime import datetime
from typing import Dict, Any, List

logger = logging.getLogger("bti.connectors.slack")


class SlackConnector:
    """Parses and normalises Slack audit log events."""

    SOURCE = "slack"

    RISKY_ACTIONS = {"file_shared", "file_downloaded", "file_uploaded", "message_deleted", "channel_deleted"}

    def parse(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        user_id = str(
            raw.get("user_id") or
            raw.get("actor", {}).get("user", {}).get("id") or
            raw.get("user") or
            "slack_unknown"
        )
        action = str(raw.get("action") or raw.get("event_type") or "message_posted").lower()
        channel = raw.get("channel") or raw.get("channel_id") or "#general"
        message_count = int(raw.get("messages", 1))
        file_shared = 1 if "file" in action else 0
        after_hours = bool(raw.get("off_hours", False))
        bytes_tx = int(raw.get("bytes") or raw.get("file_size") or 0)
        is_risky = action in self.RISKY_ACTIONS

        return {
            "user_id":            user_id,
            "event_type":         "message_activity",
            "action_type":        "SLACK",
            "resource_accessed":  str(channel)[:255],
            "destination_ip":     raw.get("ip") or raw.get("source_ip"),
            "bytes_transferred":  bytes_tx,
            "features": {
                "message_count":    message_count,
                "file_shared":      file_shared,
                "off_hours_login":  int(after_hours),
                "http_upload_bytes": bytes_tx,
            },
            "context_indicators": {
                "is_after_hours_access":      after_hours,
                "has_recent_data_exfil_alert": is_risky and bytes_tx > 500_000,
            },
            "asset_tier": "TIER3",
            "source":     self.SOURCE,
        }

    def parse_batch(self, records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        results = []
        for r in records:
            try:
                results.append(self.parse(r))
            except Exception as e:
                logger.warning(f"SlackConnector parse error: {e}")
        return results

    def health_check(self) -> Dict[str, Any]:
        return {"connector": self.SOURCE, "status": "online", "checked_at": datetime.utcnow().isoformat()}
