"""
app/services/connectors/vpn_connector.py
VPN / Active Directory log connector.
Normalises VPN access logs into BTI NormalizedEvent format.
"""
import logging
from datetime import datetime
from typing import Dict, Any, List

logger = logging.getLogger("bti.connectors.vpn")


class VPNConnector:
    """Parses and normalises VPN / Active Directory authentication logs."""

    SOURCE = "vpn"

    def parse(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        user_id = str(raw.get("user_id") or raw.get("user") or raw.get("username") or "vpn_unknown")
        ip = raw.get("ip") or raw.get("remote_ip") or raw.get("source_ip")
        status = str(raw.get("status", "success")).lower()
        off_hours = bool(raw.get("off_hours", False))
        duration = int(raw.get("duration_seconds", 0))
        bytes_in = int(raw.get("bytes_in", 0))
        bytes_out = int(raw.get("bytes_out", 0))
        failed = 1 if status in ("failed", "timeout", "denied") else 0

        return {
            "user_id":            user_id,
            "event_type":         "vpn_connection",
            "action_type":        "VPN",
            "resource_accessed":  raw.get("resource") or raw.get("target") or "VPN Gateway",
            "destination_ip":     ip,
            "bytes_transferred":  bytes_in + bytes_out,
            "features": {
                "vpn_login_count":     1,
                "off_hours_login":     int(off_hours),
                "failed_logins_spike": failed,
                "session_duration_s":  duration,
                "bytes_in":            bytes_in,
                "bytes_out":           bytes_out,
            },
            "context_indicators": {
                "is_after_hours_access":      off_hours,
                "has_policy_violation_flag":  failed == 1,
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
                logger.warning(f"VPNConnector parse error: {e}")
        return results

    def health_check(self) -> Dict[str, Any]:
        return {"connector": self.SOURCE, "status": "online", "checked_at": datetime.utcnow().isoformat()}
