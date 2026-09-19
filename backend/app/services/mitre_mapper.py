"""
app/services/mitre_mapper.py
M5 MITRE ATT&CK Static Mapping Service.
Maps anomalous behavioral features to standard MITRE Enterprise TTPs.
"""
from typing import Dict, List, Any

# Static MITRE ATT&CK Enterprise Matrix (8 core behavioral mappings)
FEATURE_TO_TTP: Dict[str, Dict[str, str]] = {
    "bulk_op_flag": {
        "technique_id": "T1005",
        "technique_name": "Data from Local System",
        "tactic": "Collection",
        "description": "Adversary extracted large volumes of data from local system repositories."
    },
    "file_copy_count": {
        "technique_id": "T1005",
        "technique_name": "Data from Local System",
        "tactic": "Collection",
        "description": "Excessive local file access and copy operations observed."
    },
    "external_share_count": {
        "technique_id": "T1048",
        "technique_name": "Exfiltration Over Alternative Protocol",
        "tactic": "Exfiltration",
        "description": "Sensitive files transferred to external domains or non-approved services."
    },
    "download_volume_mb": {
        "technique_id": "T1030",
        "technique_name": "Data Transfer Size Limits",
        "tactic": "Exfiltration",
        "description": "Abnormal volume of data egressed exceeding standard operational baselines."
    },
    "http_upload_bytes": {
        "technique_id": "T1048.003",
        "technique_name": "Exfiltration Over Web Service",
        "tactic": "Exfiltration",
        "description": "Anomalous outbound HTTP/HTTPS payload volume detected."
    },
    "is_new_device": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts",
        "tactic": "Defense Evasion / Initial Access",
        "description": "Authentication initiated from an unrecognized hardware device or IP."
    },
    "privilege_escalation_flag": {
        "technique_id": "T1078.003",
        "technique_name": "Valid Accounts: Local Accounts",
        "tactic": "Privilege Escalation",
        "description": "User escalated privileges to local administrator or accessed restricted resources."
    },
    "failed_login_count": {
        "technique_id": "T1110",
        "technique_name": "Brute Force",
        "tactic": "Credential Access",
        "description": "Multiple sequential failed login attempts detected prior to session establishment."
    },
    "is_after_hours_access": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts (Off-Hours Activity)",
        "tactic": "Defense Evasion",
        "description": "Account activity observed outside standard business working hours."
    },
    "asset_tier_max": {
        "technique_id": "T1213",
        "technique_name": "Data from Information Repositories",
        "tactic": "Collection",
        "description": "Access targeted Tier 1 crown-jewel assets containing mission-critical data."
    }
}


def map_feature_to_ttp(feature_name: str) -> Dict[str, str]:
    """Look up MITRE technique for a specific feature."""
    return FEATURE_TO_TTP.get(feature_name, {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts",
        "tactic": "Defense Evasion",
        "description": "Activity conducted under valid employee account credentials."
    })


def map_top_features_to_ttps(top_features: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """
    Takes top-5 SHAP feature list and returns unique mapped MITRE TTPs.
    """
    seen = set()
    ttps = []
    for item in top_features:
        feat = item.get("feature")
        # Only map features that increased the risk
        if item.get("direction") == "increased_risk" and feat in FEATURE_TO_TTP:
            ttp = FEATURE_TO_TTP[feat]
            if ttp["technique_id"] not in seen:
                seen.add(ttp["technique_id"])
                ttps.append(ttp)
    return ttps