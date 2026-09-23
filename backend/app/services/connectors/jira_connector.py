"""
app/services/connectors/jira_connector.py
Jira Enterprise ticket activity connector.
Normalises Jira issue events (created, updated, deleted, commented) into BTI NormalizedEvent format.
"""
import logging
from datetime import datetime
from typing import Dict, Any, List

logger = logging.getLogger("bti.connectors.jira")


class JiraConnector:
    """Parses and normalises Jira webhook events."""

    SOURCE = "jira"

    SENSITIVE_PROJECTS = {"SEC", "INFRA", "HR", "PAYROLL", "LEGAL"}

    def parse(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        user_id = str(
            raw.get("user_id") or
            raw.get("user", {}).get("accountId") or
            raw.get("user", {}).get("emailAddress") or
            raw.get("actor") or
            "jira_unknown"
        )
        event_type = str(raw.get("webhookEvent") or raw.get("event_type") or "jira_issue_updated").lower()
        project_key = str(
            raw.get("project_key") or
            (raw.get("issue") or {}).get("fields", {}).get("project", {}).get("key") or
            "UNKNOWN"
        ).upper()
        issue_key = (raw.get("issue") or {}).get("key") or raw.get("issue_key") or "JIRA-0"
        after_hours = bool(raw.get("off_hours", False))
        is_sensitive = project_key in self.SENSITIVE_PROJECTS

        return {
            "user_id":            user_id,
            "event_type":         "ticket_activity",
            "action_type":        "JIRA",
            "resource_accessed":  f"{project_key}/{issue_key}"[:255],
            "destination_ip":     raw.get("ip") or raw.get("source_ip"),
            "bytes_transferred":  0,
            "features": {
                "ticket_events":      1,
                "sensitive_project":  int(is_sensitive),
                "off_hours_login":    int(after_hours),
            },
            "context_indicators": {
                "is_after_hours_access":     after_hours,
                "has_policy_violation_flag": is_sensitive and "delete" in event_type,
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
                logger.warning(f"JiraConnector parse error: {e}")
        return results

    def health_check(self) -> Dict[str, Any]:
        return {"connector": self.SOURCE, "status": "online", "checked_at": datetime.utcnow().isoformat()}
