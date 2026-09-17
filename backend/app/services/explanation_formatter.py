"""
app/services/explanation_formatter.py
Generates human-readable, executive explanations from SHAP feature attributions.
"""
from typing import List, Dict, Any

REASON_TEMPLATES = {
    "is_after_hours_access": "User logged in outside normal corporate working hours.",
    "is_off_hours": "User authenticated outside normal scheduled working hours.",
    "file_copy_count": "Excessive file access: accessed {observed} files vs standard baseline.",
    "is_new_device": "Authentication established from a hardware device never seen before for this user.",
    "http_upload_bytes": "Outbound data transfer of {observed} bytes — significantly above normal traffic.",
    "download_volume_mb": "Downloaded {observed} MB — substantial deviation from baseline.",
    "asset_tier_max": "Activity targeted a Tier 1 Critical Asset (Crown Jewel repository).",
    "bulk_op_flag": "Rapid file operations detected (bulk access in under 5 minutes).",
    "privilege_escalation_flag": "Unauthorized privilege escalation attempted in current session.",
    "external_share_count": "Files shared with external addresses outside the corporate domain.",
    "failed_login_count": "Consecutive failed login attempts detected prior to access.",
    "usb_connect_count": "Removable USB storage device attached during high-volume operations."
}


def generate_plain_language_summary(
    user_id: str,
    display_score: int,
    risk_band: str,
    top_features: List[Dict[str, Any]]
) -> str:
    """
    Synthesizes top SHAP contributing features into an executive incident narrative.
    """
    bullet_points = []
    for f in top_features:
        name = f.get("feature")
        if f.get("direction") == "increased_risk":
            template = REASON_TEMPLATES.get(name, f"Unusual spike observed in {name}.")
            obs = f.get("observed_value")
            text = template.format(observed=obs or "elevated")
            bullet_points.append(text)

    if not bullet_points:
        return f"User {user_id} scored {display_score}/100 ({risk_band}) based on baseline behavioral variance."

    joined_reasons = " ".join(bullet_points[:3])
    summary = (
        f"User {user_id} was flagged as {risk_band} risk (Threat Score: {display_score}/100). "
        f"Key contributing factors: {joined_reasons}"
    )
    return summary
