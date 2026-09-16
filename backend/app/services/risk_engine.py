"""
app/services/risk_engine.py
M4 Risk Engine — Signal C computation, signal fusion, risk band classification.

Formula:
    R = α·A + β·B + γ·C + δ·D
    α=0.40  β=0.35  γ=0.15  δ=0.10

Where:
    A = Signal A (anomaly score from IF + LSTM)
    B = Signal B (behavioural baseline deviation, Z-score normalised)
    C = Signal C (context score from 5 binary indicators)
    D = Asset tier weight (from asset_registry: TIER1=1.0, TIER2=0.75, TIER3=0.5)
"""
import math
import logging
from typing import Dict, Any

logger = logging.getLogger(__name__)

# ── Fusion weights (must sum to 1.0) ─────────────────────────────────────────
ALPHA = 0.40   # Signal A weight — ML anomaly
BETA  = 0.35   # Signal B weight — behavioural baseline
GAMMA = 0.15   # Signal C weight — context indicators
DELTA = 0.10   # Signal D weight — asset tier

# ── Risk band thresholds ──────────────────────────────────────────────────────
RISK_THRESHOLDS = [
    (0.80, "CRITICAL"),
    (0.60, "HIGH"),
    (0.40, "MEDIUM"),
    (0.0,  "LOW"),
]

# ── Context indicator keys ────────────────────────────────────────────────────
CONTEXT_INDICATORS = [
    "is_privileged_user",          # user has admin/privileged access
    "is_termination_period",       # user in notice period or recently resigned
    "has_policy_violation_flag",   # existing HR/IT policy violation on record
    "is_after_hours_access",       # current event is outside 09:00–18:00
    "has_recent_data_exfil_alert", # another system flagged potential exfil in 24h
]


# ─────────────────────────────────────────────────────────────────────────────
# Signal C — Context Score
# ─────────────────────────────────────────────────────────────────────────────

def compute_context_score(context_indicators: Dict[str, bool]) -> float:
    """
    Compute Signal C from 5 binary contextual risk indicators.

    Each indicator contributes equally (weight = 1/5 = 0.20).
    Returns a float in [0.0, 1.0].

    Args:
        context_indicators: dict with boolean values for the 5 keys:
            is_privileged_user, is_termination_period,
            has_policy_violation_flag, is_after_hours_access,
            has_recent_data_exfil_alert

    Returns:
        Signal C float in [0.0, 1.0]
    """
    total = 0.0
    for key in CONTEXT_INDICATORS:
        if context_indicators.get(key, False):
            total += 0.20   # each indicator = 20% contribution
    signal_c = min(total, 1.0)
    logger.debug("Signal C computed: %.4f from %s", signal_c, context_indicators)
    return signal_c


# ─────────────────────────────────────────────────────────────────────────────
# Signal Fusion
# ─────────────────────────────────────────────────────────────────────────────

def fuse_signals(
    signal_a: float,
    signal_b: float,
    signal_c: float,
    signal_d: float,
) -> float:
    """
    Fuse the four signals into raw composite risk score R.

    R = α·A + β·B + γ·C + δ·D

    All inputs should be in [0.0, 1.0].
    Returns raw_score_r clamped to [0.0, 1.0].
    """
    raw_score = (
        ALPHA * signal_a
        + BETA  * signal_b
        + GAMMA * signal_c
        + DELTA * signal_d
    )
    raw_score_r = max(0.0, min(1.0, raw_score))
    logger.debug(
        "Signal fusion: A=%.4f B=%.4f C=%.4f D=%.4f → R=%.4f",
        signal_a, signal_b, signal_c, signal_d, raw_score_r,
    )
    return raw_score_r


# ─────────────────────────────────────────────────────────────────────────────
# Risk Band Classification
# ─────────────────────────────────────────────────────────────────────────────

def classify_band(raw_score_r: float) -> str:
    """
    Map raw composite score R to a categorical risk band.

    Thresholds:
        R >= 0.80 → CRITICAL
        R >= 0.60 → HIGH
        R >= 0.40 → MEDIUM
        R <  0.40 → LOW
    """
    for threshold, band in RISK_THRESHOLDS:
        if raw_score_r >= threshold:
            return band
    return "LOW"


# ─────────────────────────────────────────────────────────────────────────────
# Asset Tier → Signal D
# ─────────────────────────────────────────────────────────────────────────────

def asset_tier_to_signal_d(tier: str) -> float:
    """
    Convert asset tier string to Signal D weight.

    TIER1 (Crown Jewels)  → 1.0
    TIER2 (Sensitive)     → 0.75
    TIER3 (Standard)      → 0.50
    """
    mapping = {"TIER1": 1.0, "TIER2": 0.75, "TIER3": 0.50}
    return mapping.get(tier.upper(), 0.50)