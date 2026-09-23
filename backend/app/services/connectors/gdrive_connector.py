"""
app/services/connectors/gdrive_connector.py
Google Drive Audit log connector.
Normalises Drive activity events (view, download, share, delete) into BTI NormalizedEvent format.
"""
import logging
from datetime import datetime
from typing import Dict, Any, List

logger = logging.getLogger("bti.connectors.gdrive")


class GDriveConnector:
    """Parses and normalises Google Drive audit events."""

    SOURCE = "gdrive"

    # Drive event types that indicate potential exfiltration
    RISKY_EVENTS = {"download", "copy", "move", "share", "external_share", "print"}

    def parse(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        user_id = str(
            raw.get("user_id") or raw.get("user") or raw.get("actor", {}).get("email") or "gdrive_unknown"
        )
        event_name = str(raw.get("event_name") or raw.get("event_type") or raw.get("action") or "view").lower()
        file_name = raw.get("file") or raw.get("doc_title") or raw.get("resource") or ""
        file_path = raw.get("path") or raw.get("file_path") or file_name
        bytes_tx = int(raw.get("bytes") or raw.get("size") or 0)
        copies = int(raw.get("copies", 1 if event_name in ("download", "copy") else 0))
        is_external = bool(raw.get("external", "external" in event_name))
        after_hours = bool(raw.get("off_hours", False))

        return {
            "user_id":            user_id,
            "event_type":         "file_access",
            "action_type":        "GDRIVE",
            "resource_accessed":  str(file_path)[:255],
            "destination_ip":     raw.get("ip") or raw.get("destination_ip"),
            "bytes_transferred":  bytes_tx,
            "features": {
                "file_copy_count":    copies,
                "http_upload_bytes":  bytes_tx if event_name in ("download", "copy") else 0,
                "off_hours_login":    int(after_hours),
                "external_share":     int(is_external),
            },
            "context_indicators": {
                "is_after_hours_access":      after_hours,
                "has_recent_data_exfil_alert": event_name in self.RISKY_EVENTS and bytes_tx > 1_000_000,
            },
            "asset_tier": "TIER2",
            "source":     self.SOURCE,
        }

    def parse_batch(self, records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        results = []
        for r in records:
            try:
                results.append(self.parse(r))
            except Exception as e:
                logger.warning(f"GDriveConnector parse error: {e}")
        return results

    def health_check(self) -> Dict[str, Any]:
        return {"connector": self.SOURCE, "status": "online", "checked_at": datetime.utcnow().isoformat()}
