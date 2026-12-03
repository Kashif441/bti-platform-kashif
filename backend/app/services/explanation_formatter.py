"""
app/services/explanation_formatter.py
Generates dynamic human-readable explanations from SHAP feature attributions.

Improvements over v1:
- Multiple sentence variants per feature - randomly selected so output differs each run
- Handles all three directions: increased_risk, reduced_risk, and neutral
- LOW risk shows protective features (what's keeping the user safe)
- MEDIUM shows elevated features with softer language
- HIGH/CRITICAL shows risk drivers with strong language
- Context paragraph has 3 variants per band - randomly picked
"""
import random
from typing import List, Dict, Any

# Each feature maps to:
#   (label, [risk_templates], [protect_templates])
# {observed} is replaced with the real value from SHAP
# risk_templates   → used when direction == "increased_risk"
# protect_templates → used when direction == "reduced_risk"
FEATURE_LABELS = {
    "login_count": (
        "Login Frequency",
        [
            "User logged in {observed} times - well above their normal session average.",
            "{observed} login events recorded in this observation window, a significant spike.",
            "Login count of {observed} is a notable deviation from the user's baseline pattern.",
        ],
        [
            "Login frequency ({observed} sessions) is within the user's normal range.",
            "Only {observed} logins recorded - consistent with expected daily activity.",
        ],
    ),
    "after_hours_logins": (
        "After-Hours Logins",
        [
            "User authenticated {observed} times outside business hours (9AM–6PM).",
            "{observed} after-hours login events detected - a strong temporal anomaly.",
            "Late-night or early-morning access recorded {observed} times this session.",
        ],
        [
            "No significant after-hours login activity detected ({observed} events).",
            "After-hours access ({observed} events) is within acceptable limits for this role.",
        ],
    ),
    "logoff_count": (
        "Logoff Behaviour",
        [
            "Low logoff count ({observed}) suggests sessions were left open deliberately.",
            "Only {observed} logoff events - indicates prolonged or persistent session activity.",
            "Infrequent logoffs ({observed}) may point to an unattended or persistent session.",
        ],
        [
            "Regular logoff behaviour observed ({observed} events) - sessions properly closed.",
            "Logoff count ({observed}) is consistent with normal end-of-session discipline.",
        ],
    ),
    "file_ops_count": (
        "File Operations",
        [
            "User performed {observed} file operations - a major spike from their baseline.",
            "{observed} file read/write/delete events recorded - bulk file activity pattern.",
            "File operation volume ({observed}) is far above this user's 14-day rolling average.",
        ],
        [
            "File operation count ({observed}) is within the user's normal working range.",
            "Only {observed} file operations - no bulk access pattern detected.",
        ],
    ),
    "exe_file_count": (
        "Executable Access",
        [
            "User accessed {observed} executable files - possible privilege escalation attempt.",
            "{observed} .exe/.sh file accesses detected, which is unusual for this user's role.",
            "Executable file touch count ({observed}) significantly exceeds the user's norm.",
        ],
        [
            "Executable file access ({observed}) is within expected bounds for this role.",
            "Only {observed} executable accesses - no privilege escalation signal.",
        ],
    ),
    "http_count": (
        "HTTP Request Volume",
        [
            "User made {observed} HTTP requests - far above normal browsing activity.",
            "{observed} outbound HTTP events suggest automated or scripted data transfer.",
            "HTTP request volume ({observed}) is consistent with data staging behaviour.",
        ],
        [
            "HTTP activity ({observed} requests) is within normal browsing patterns.",
            "Outbound HTTP volume ({observed}) poses no exfiltration concern.",
        ],
    ),
    "unique_urls": (
        "Unique URLs Visited",
        [
            "User visited {observed} unique URLs - suggests data staging or cloud exfiltration.",
            "{observed} distinct web destinations accessed - atypical browsing breadth.",
            "URL diversity of {observed} unique endpoints is abnormally high for this user.",
        ],
        [
            "URL diversity ({observed} unique sites) is within expected browsing norms.",
            "Only {observed} unique URLs - focused, normal web usage pattern.",
        ],
    ),
    "device_events": (
        "Device Events",
        [
            "User triggered {observed} device events - possible USB or external media usage.",
            "{observed} hardware device interactions recorded, including potential removable media.",
            "Device event count ({observed}) is elevated - review for USB data transfer.",
        ],
        [
            "Device event count ({observed}) is within acceptable limits.",
            "Only {observed} device interactions - no removable media concern.",
        ],
    ),
    "emails_sent": (
        "Emails Sent",
        [
            "User sent {observed} emails - significantly above normal communication volume.",
            "{observed} outbound emails in this window - a bulk forwarding pattern.",
            "Email send volume ({observed}) deviates sharply from the user's baseline.",
        ],
        [
            "Email send count ({observed}) is within normal communication patterns.",
            "Only {observed} emails sent - no bulk forwarding signal detected.",
        ],
    ),
    "emails_after_hours": (
        "After-Hours Emails",
        [
            "User sent {observed} emails outside working hours - highly unusual.",
            "{observed} after-hours email events detected - potential covert communication.",
            "Late-night email activity ({observed} messages) is a strong behavioural anomaly.",
        ],
        [
            "After-hours email activity ({observed} messages) is negligible.",
            "No meaningful after-hours email pattern - only {observed} events.",
        ],
    ),
    "avg_attachments": (
        "Email Attachments",
        [
            "Average of {observed} attachments per email - a potential data leakage indicator.",
            "High attachment rate ({observed} per email) suggests deliberate data packaging.",
            "Email attachment density ({observed} avg) is above the safe threshold for data egress.",
        ],
        [
            "Attachment rate ({observed} per email) is within normal communication norms.",
            "Low attachment volume ({observed} avg) poses no data leakage concern.",
        ],
    ),
    "session_ratio": (
        "Session Activity Ratio",
        [
            "Session activity ratio of {observed} indicates a sustained high-intensity session.",
            "User's session-to-idle ratio ({observed}) points to prolonged focused activity.",
            "High session ratio ({observed}) - user was continuously active without normal breaks.",
        ],
        [
            "Session activity ratio ({observed}) reflects normal work rhythm.",
            "User's session pattern ({observed} ratio) is consistent with their typical day.",
        ],
    ),
    "after_hrs_ratio": (
        "After-Hours Ratio",
        [
            "{observed} of all activity occurred outside business hours - a major red flag.",
            "Over {observed} of this user's session time was logged after hours.",
            "After-hours ratio of {observed} places this user in the highest-risk temporal band.",
        ],
        [
            "After-hours activity ratio ({observed}) is within acceptable bounds.",
            "Only {observed} of activity falls outside business hours - no temporal anomaly.",
        ],
    ),
    # Legacy keys kept for backward compatibility
    "file_copy_count": (
        "File Copy Count",
        ["User copied {observed} files - consistent with a bulk exfiltration pattern."],
        ["File copy activity ({observed} files) is within normal operational limits."],
    ),
    "http_upload_bytes": (
        "Outbound Data Upload",
        ["Outbound upload of {observed} bytes far exceeds normal outbound traffic."],
        ["Upload volume ({observed} bytes) is within acceptable egress thresholds."],
    ),
    "download_volume_mb": (
        "Data Download Volume",
        ["Downloaded {observed} MB - substantial deviation from the user's baseline."],
        ["Download volume ({observed} MB) is within expected usage for this role."],
    ),
    "usb_connect_count": (
        "USB Device Usage",
        ["Removable USB device attached {observed} times during a high-volume session."],
        ["USB activity ({observed} connections) is within approved device policy."],
    ),
    "failed_login_count": (
        "Failed Login Attempts",
        ["{observed} consecutive failed login attempts detected before session establishment."],
        ["Failed login count ({observed}) is within normal authentication tolerance."],
    ),
    "external_share_count": (
        "External File Sharing",
        ["{observed} files shared externally - outside the corporate domain boundary."],
        ["External sharing activity ({observed} events) is within policy limits."],
    ),
    "bulk_op_flag": (
        "Bulk File Operations",
        ["Rapid bulk file operations detected - {observed} events within a short window."],
        ["No bulk file operation pattern detected ({observed} flag)."],
    ),
    "is_after_hours_access": (
        "After-Hours Access",
        ["Authentication event occurred outside scheduled working hours."],
        ["Access timing is within standard business hours - no temporal anomaly."],
    ),
    "is_new_device": (
        "Unrecognised Device",
        ["Login initiated from a device not previously associated with this user account."],
        ["User authenticated from a known, registered device - no new device flag."],
    ),
    "asset_tier_max": (
        "Crown Jewel Asset Access",
        ["Activity targeted a Tier 1 Critical Asset - highest sensitivity classification."],
        ["Asset access remained within Tier 2/3 - no crown jewel systems touched."],
    ),
}

# 3 context paragraph variants per band - randomly selected each call
CONTEXT_VARIANTS = {
    "CRITICAL": [
        "This user's behavioral signals converge on a known insider threat exfiltration pattern. The combination of anomalous file activity, temporal deviation, and network behaviour exceeds the critical threshold.",
        "Behavioral analysis across all monitored dimensions places this user at maximum threat level. The signal profile is consistent with a malicious insider acting with deliberate intent to exfiltrate data.",
        "Multiple correlated anomalies detected simultaneously - a hallmark of coordinated insider threat activity. The risk posture demands immediate containment before further data exposure occurs.",
    ],
    "HIGH": [
        "Multiple behavioral signals are significantly outside this user's established 14-day baseline. The pattern warrants urgent SOC investigation before the threat escalates to critical.",
        "The user's activity deviates substantially from both their personal baseline and peer-group norms across several monitored dimensions. Analyst review is required within the hour.",
        "Anomalous behaviour detected across correlated signal channels. The combined risk posture suggests either intentional misuse or a compromised account under active exploitation.",
    ],
    "MEDIUM": [
        "Some behavioral indicators are elevated above the user's normal baseline, but have not yet reached critical thresholds. Continued passive monitoring is advised before escalating.",
        "Partial anomaly signature detected. The user's activity shows selective deviation from baseline - not yet conclusive, but warrants watchlist placement for 48-hour re-evaluation.",
        "Risk indicators are above baseline in isolated dimensions. The overall pattern does not yet confirm malicious intent, but the user should remain under enhanced monitoring.",
    ],
    "LOW": [
        "User's behavioral profile is well within their established baseline across all monitored dimensions. Protective factors - normal session times, expected file activity, and standard communication patterns - all contribute to a low-risk assessment.",
        "Activity patterns are consistent with this user's historical profile and peer-group norms. No anomalous signals were detected in this observation window across file, network, or temporal dimensions.",
        "Behavioral signals are stable. The user's session activity, file operations, and communication frequency all fall within acceptable thresholds. No threat indicators present at this time.",
    ],
}

ACTION_VARIANTS = {
    "CRITICAL": [
        "Immediately isolate the user account and escalate to the incident response team.",
        "Suspend user access pending forensic investigation - escalate to CISO immediately.",
        "Contain the account, preserve forensic artefacts, and open a P1 incident case.",
    ],
    "HIGH": [
        "Escalate to SOC analyst for immediate review - target response within 1 hour.",
        "Open an investigation case and assign to a Tier 2 analyst for deep-dive review.",
        "Escalate to SOC. Collect endpoint logs and review the user's recent access history.",
    ],
    "MEDIUM": [
        "Place user on enhanced monitoring watchlist. Re-evaluate in 48 hours.",
        "Log for follow-up review. If indicators persist, escalate to HIGH within 48 hours.",
        "No immediate action required. Schedule analyst review within the next business day.",
    ],
    "LOW": [
        "No immediate action required. Continue standard monitoring cadence.",
        "User appears low-risk. No action needed - monitor passively.",
        "Routine observation only. Re-score after the next monitoring cycle.",
    ],
}


def _pick_template(templates: List[str], observed) -> str:
    """Randomly select a template and fill {observed}."""
    template = random.choice(templates)
    try:
        return template.format(observed=observed if observed is not None else "elevated")
    except Exception:
        return template


def generate_plain_language_summary(
    user_id: str,
    display_score: int,
    risk_band: str,
    top_features: List[Dict[str, Any]],
) -> str:
    band = (risk_band or "HIGH").upper()
    if band not in CONTEXT_VARIANTS:
        band = "HIGH"

    context = random.choice(CONTEXT_VARIANTS[band])
    action  = random.choice(ACTION_VARIANTS[band])

    indicators = []

    if band in ("HIGH", "CRITICAL"):
        # Show what's driving the risk up
        for f in top_features:
            if f.get("direction") == "increased_risk":
                name = f.get("feature", "")
                entry = FEATURE_LABELS.get(name)
                if entry:
                    label, risk_tmpls, _ = entry
                    desc = _pick_template(risk_tmpls, f.get("observed_value"))
                else:
                    label = name.replace("_", " ").title()
                    desc = f"Elevated {label.lower()} detected above baseline."
                indicators.append(f"{label}: {desc}")

    elif band == "MEDIUM":
        # Show elevated features first, then one protective if space
        for f in top_features:
            name = f.get("feature", "")
            entry = FEATURE_LABELS.get(name)
            if f.get("direction") == "increased_risk":
                if entry:
                    label, risk_tmpls, _ = entry
                    desc = _pick_template(risk_tmpls, f.get("observed_value"))
                else:
                    label = name.replace("_", " ").title()
                    desc = f"Slightly elevated {label.lower()} - above baseline but not critical."
                indicators.append(f"{label}: {desc}")
            elif f.get("direction") == "reduced_risk" and len(indicators) >= 2:
                if entry:
                    label, _, prot_tmpls = entry
                    desc = _pick_template(prot_tmpls, f.get("observed_value"))
                    indicators.append(f"{label}: {desc}")
                break  # one protective factor is enough for MEDIUM

    else:  # LOW
        # Show what's protecting the user
        for f in top_features:
            if f.get("direction") == "reduced_risk":
                name = f.get("feature", "")
                entry = FEATURE_LABELS.get(name)
                if entry:
                    label, _, prot_tmpls = entry
                    desc = _pick_template(prot_tmpls, f.get("observed_value"))
                else:
                    label = name.replace("_", " ").title()
                    desc = f"{label} is within normal expected range."
                indicators.append(f"{label}: {desc}")

        # If SHAP returned no reduced_risk features for a LOW user, note the top features are normal
        if not indicators:
            for f in top_features[:3]:
                name = f.get("feature", "")
                entry = FEATURE_LABELS.get(name)
                if entry:
                    label, _, prot_tmpls = entry
                    desc = _pick_template(prot_tmpls, f.get("observed_value"))
                    indicators.append(f"{label}: {desc}")

    if not indicators:
        # Final fallback - should rarely trigger
        return (
            f"THREAT SCORE: {display_score}/100 | {band}\n\n"
            f"{context}\n\n"
            f"No specific feature indicators available for '{user_id}' in this observation window.\n\n"
            f"RECOMMENDED ACTION: {action}"
        )

    numbered = "\n".join([f"{i+1}. {r}" for i, r in enumerate(indicators[:4])])
    section_label = "PROTECTIVE FACTORS" if band == "LOW" else "TOP RISK INDICATORS"

    return (
        f"THREAT SCORE: {display_score}/100 | {band}\n\n"
        f"{context}\n\n"
        f"{section_label}:\n{numbered}\n\n"
        f"RECOMMENDED ACTION: {action}"
    )
