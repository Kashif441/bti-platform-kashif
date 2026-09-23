"""
app/services/connectors/gitlab_connector.py
GitLab Code Repository connector.
Normalises git push, clone, and pipeline events into BTI NormalizedEvent format.
"""
import logging
from datetime import datetime
from typing import Dict, Any, List

logger = logging.getLogger("bti.connectors.gitlab")


class GitLabConnector:
    """Parses and normalises GitLab webhook events."""

    SOURCE = "gitlab"

    def parse(self, raw: Dict[str, Any]) -> Dict[str, Any]:
        user_id = str(
            raw.get("user_id") or raw.get("user") or raw.get("author") or
            raw.get("user_username") or "gitlab_unknown"
        )
        event_kind = str(raw.get("object_kind") or raw.get("event_type") or "push").lower()
        repo = raw.get("repo") or raw.get("project", {}).get("path_with_namespace") or raw.get("repository", {}).get("name") or "unknown_repo"
        commits = int(raw.get("commits", len(raw.get("commits_list", [])) or 1))
        clones = int(raw.get("clones", 0))
        after_hours = bool(raw.get("off_hours", False))
        branch = raw.get("ref", raw.get("branch", "main"))

        return {
            "user_id":            user_id,
            "event_type":         "code_commit",
            "action_type":        "GITLAB",
            "resource_accessed":  f"{repo}@{branch}"[:255],
            "destination_ip":     raw.get("ip") or raw.get("remote_ip"),
            "bytes_transferred":  int(raw.get("bytes", 0)),
            "features": {
                "code_commits":      commits,
                "repo_clone_count":  clones,
                "off_hours_login":   int(after_hours),
                "file_ops_count":    commits,
            },
            "context_indicators": {
                "is_after_hours_access": after_hours,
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
                logger.warning(f"GitLabConnector parse error: {e}")
        return results

    def health_check(self) -> Dict[str, Any]:
        return {"connector": self.SOURCE, "status": "online", "checked_at": datetime.utcnow().isoformat()}
