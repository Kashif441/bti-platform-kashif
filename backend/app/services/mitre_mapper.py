"""
app/services/mitre_mapper.py
M5 MITRE ATT&CK Static Mapping Service.
Maps all 13 CERT insider threat behavioral features to MITRE Enterprise TTPs.
"""
from typing import Dict, List, Any

# Full coverage: all 13 CERT features + legacy keys
FEATURE_TO_TTP: Dict[str, Dict[str, str]] = {
    # ── CERT v4.2 core features ────────────────────────────────────────────────
    "login_count": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts",
        "tactic": "Initial Access / Persistence",
        "description": "Abnormally high login frequency may indicate credential sharing, session hijacking, or automated scripted access.",
    },
    "after_hours_logins": {
        "technique_id": "T1078.004",
        "technique_name": "Valid Accounts: Cloud Accounts (Off-Hours)",
        "tactic": "Defense Evasion",
        "description": "Authentication outside business hours to avoid detection by monitoring staff or security operations teams.",
    },
    "logoff_count": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts — Persistent Session",
        "tactic": "Persistence",
        "description": "Low logoff frequency suggests sessions are intentionally kept open to maintain persistent access.",
    },
    "file_ops_count": {
        "technique_id": "T1005",
        "technique_name": "Data from Local System",
        "tactic": "Collection",
        "description": "High-volume file read/write operations consistent with bulk data staging prior to exfiltration.",
    },
    "exe_file_count": {
        "technique_id": "T1204.002",
        "technique_name": "User Execution: Malicious File",
        "tactic": "Execution / Privilege Escalation",
        "description": "Execution or access of multiple executable files may indicate privilege escalation tooling or malware staging.",
    },
    "http_count": {
        "technique_id": "T1071.001",
        "technique_name": "Application Layer Protocol: Web Protocols",
        "tactic": "Command and Control / Exfiltration",
        "description": "Anomalous outbound HTTP/HTTPS volume consistent with data transfer to external web services.",
    },
    "unique_urls": {
        "technique_id": "T1567",
        "technique_name": "Exfiltration Over Web Service",
        "tactic": "Exfiltration",
        "description": "Access to a large number of unique external URLs suggests reconnaissance of cloud storage or exfiltration endpoints.",
    },
    "device_events": {
        "technique_id": "T1052.001",
        "technique_name": "Exfiltration over Physical Medium: USB",
        "tactic": "Exfiltration",
        "description": "Elevated device events including removable media connections indicate potential physical data exfiltration.",
    },
    "emails_sent": {
        "technique_id": "T1048",
        "technique_name": "Exfiltration Over Alternative Protocol",
        "tactic": "Exfiltration",
        "description": "High outbound email volume consistent with bulk data forwarding to personal or external accounts.",
    },
    "emails_after_hours": {
        "technique_id": "T1048",
        "technique_name": "Exfiltration Over Alternative Protocol (Off-Hours)",
        "tactic": "Exfiltration / Defense Evasion",
        "description": "After-hours email activity avoids monitoring and may indicate covert data staging via email.",
    },
    "avg_attachments": {
        "technique_id": "T1048.003",
        "technique_name": "Exfiltration Over Web Service: Exfiltration to Cloud Storage",
        "tactic": "Exfiltration",
        "description": "High average attachment rate per email is consistent with systematic document exfiltration via email.",
    },
    "session_ratio": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts — Sustained Session",
        "tactic": "Persistence",
        "description": "Sustained high session activity ratio indicates continuous operation inconsistent with normal work patterns.",
    },
    "after_hrs_ratio": {
        "technique_id": "T1078.004",
        "technique_name": "Valid Accounts: Off-Hours Temporal Pattern",
        "tactic": "Defense Evasion",
        "description": "Majority of activity occurring outside business hours is a strong indicator of deliberate evasion of real-time monitoring.",
    },
    # ── Legacy / extended keys ─────────────────────────────────────────────────
    "file_copy_count": {
        "technique_id": "T1005",
        "technique_name": "Data from Local System",
        "tactic": "Collection",
        "description": "Excessive local file copy operations observed — bulk data staging pattern.",
    },
    "http_upload_bytes": {
        "technique_id": "T1048.003",
        "technique_name": "Exfiltration Over Web Service",
        "tactic": "Exfiltration",
        "description": "Anomalous outbound HTTP upload payload volume detected.",
    },
    "download_volume_mb": {
        "technique_id": "T1030",
        "technique_name": "Data Transfer Size Limits",
        "tactic": "Exfiltration",
        "description": "Abnormal volume of inbound data egressed exceeding standard operational baselines.",
    },
    "usb_connect_count": {
        "technique_id": "T1052.001",
        "technique_name": "Exfiltration over Physical Medium: USB",
        "tactic": "Exfiltration",
        "description": "Removable USB device connected multiple times during a high-volume session.",
    },
    "failed_login_count": {
        "technique_id": "T1110",
        "technique_name": "Brute Force",
        "tactic": "Credential Access",
        "description": "Multiple sequential failed login attempts detected prior to session establishment.",
    },
    "external_share_count": {
        "technique_id": "T1048",
        "technique_name": "Exfiltration Over Alternative Protocol",
        "tactic": "Exfiltration",
        "description": "Files shared externally outside the corporate domain boundary.",
    },
    "bulk_op_flag": {
        "technique_id": "T1005",
        "technique_name": "Data from Local System",
        "tactic": "Collection",
        "description": "Rapid bulk file operations detected within a short time window.",
    },
    "is_after_hours_access": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts (Off-Hours Activity)",
        "tactic": "Defense Evasion",
        "description": "Account activity observed outside standard business working hours.",
    },
    "is_new_device": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts — New Device",
        "tactic": "Initial Access",
        "description": "Authentication initiated from a device not previously registered to this user.",
    },
    "asset_tier_max": {
        "technique_id": "T1213",
        "technique_name": "Data from Information Repositories",
        "tactic": "Collection",
        "description": "Activity targeted a Tier 1 crown-jewel asset containing mission-critical data.",
    },
    "privilege_escalation_flag": {
        "technique_id": "T1078.003",
        "technique_name": "Valid Accounts: Local Accounts",
        "tactic": "Privilege Escalation",
        "description": "User accessed restricted resources or escalated to local administrator privileges.",
    },
}


def map_feature_to_ttp(feature_name: str) -> Dict[str, str]:
    """Look up MITRE technique for a specific feature."""
    return FEATURE_TO_TTP.get(feature_name, {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts",
        "tactic": "Defense Evasion",
        "description": "Activity conducted under valid employee account credentials.",
    })


def map_top_features_to_ttps(top_features: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """
    Takes SHAP feature list and returns unique mapped MITRE TTPs.
    Includes increased_risk features; skips duplicates by technique_id.
    """
    seen: set = set()
    ttps: List[Dict[str, str]] = []
    for item in top_features:
        if item.get("direction") != "increased_risk":
            continue
        feat = item.get("feature", "")
        ttp = FEATURE_TO_TTP.get(feat)
        if ttp and ttp["technique_id"] not in seen:
            seen.add(ttp["technique_id"])
            ttps.append(ttp)
    return ttps
