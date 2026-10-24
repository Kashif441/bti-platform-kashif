"""
app/services/risk_engine.py
M4 & M4.2 Risk Engine — Signal Fusion, Sigmoid Transform, Display Score, Band Classification.

Formula:
    R = α·A + β·B + γ·C + δ·D
    α=0.40  β=0.35  γ=0.15  δ=0.10

Where:
    A = Signal A (anomaly score from IF + LSTM)
    B = Signal B (behavioural baseline deviation, Z-score normalised)
    C = Signal C (context score from 5 binary indicators)
    D = Asset tier weight (TIER1=1.0, TIER2=0.75, TIER3=0.50)
"""
import math
import logging
import json
from typing import Dict, Union

logger = logging.getLogger(__name__)

_REDIS_WEIGHTS_KEY = "bti:risk_weights"

# ── Fusion weights (must sum to 1.0) ─────────────────────────────────────────
DEFAULT_WEIGHTS = {
    "alpha": 0.40,   # Signal A weight — ML anomaly
    "beta":  0.35,   # Signal B weight — behavioural baseline
    "gamma": 0.15,   # Signal C weight — context indicators
    "delta": 0.10    # Signal D weight — asset tier
}

CURRENT_WEIGHTS = DEFAULT_WEIGHTS.copy()


_redis = None


def _redis_client():
    global _redis
    if _redis is None:
        try:
            import redis
            import os
            _redis = redis.Redis.from_url(os.getenv("REDIS_URL", "redis://localhost:6379/0"), socket_timeout=1)
        except Exception:
            return None
    return _redis


def _load_weights_from_redis() -> None:
    """Load persisted weights from Redis on startup."""
    global CURRENT_WEIGHTS
    try:
        r = _redis_client()
        if r:
            raw = r.get(_REDIS_WEIGHTS_KEY)
            if raw:
                CURRENT_WEIGHTS = json.loads(raw)
                logger.info("Risk weights loaded from Redis: %s", CURRENT_WEIGHTS)
    except Exception as e:
        logger.debug("Could not load weights from Redis: %s", e)


def get_current_weights() -> Dict[str, float]:
    """Return active weights. Read from Redis on every call so a change made through the API
    reaches the pipeline worker and scheduler processes too, not just the API process."""
    try:
        r = _redis_client()
        raw = r.get(_REDIS_WEIGHTS_KEY) if r else None
        if raw:
            return {**DEFAULT_WEIGHTS, **json.loads(raw)}
    except Exception as e:
        logger.debug("Weights read from Redis failed, using in-process copy: %s", e)
    return CURRENT_WEIGHTS.copy()


def set_current_weights(new_weights: Dict[str, float]) -> None:
    """Update active weights in-memory and persist to Redis."""
    global CURRENT_WEIGHTS
    CURRENT_WEIGHTS.update(new_weights)
    try:
        r = _redis_client()
        if r:
            r.set(_REDIS_WEIGHTS_KEY, json.dumps(CURRENT_WEIGHTS))
            logger.info("Risk weights persisted to Redis: %s", CURRENT_WEIGHTS)
    except Exception as e:
        logger.warning("Could not persist weights to Redis: %s", e)


# Load persisted weights at import time
_load_weights_from_redis()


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
    Each indicator contributes equally (weight = 0.20).
    Returns a float in [0.0, 1.0].
    """
    total = 0.0
    for key in CONTEXT_INDICATORS:
        if context_indicators.get(key, False):
            total += 0.20
    signal_c = round(min(total, 1.0), 4)
    logger.debug("Signal C computed: %.4f from %s", signal_c, context_indicators)
    return signal_c


# ─────────────────────────────────────────────────────────────────────────────
# Signal D — Asset Tier
# ─────────────────────────────────────────────────────────────────────────────

def asset_tier_to_signal_d(tier: str) -> float:
    """
    Convert asset tier string to Signal D weight.
    TIER1 (Crown Jewels)  → 1.0
    TIER2 (Sensitive)     → 0.75
    TIER3 (Standard)      → 0.50
    TIER4 (General)       → 0.25
    """
    mapping = {"TIER1": 1.0, "TIER2": 0.75, "TIER3": 0.50, "TIER4": 0.25}
    return mapping.get(tier.upper(), 0.50)


# ─────────────────────────────────────────────────────────────────────────────
# Signal Fusion (R)
# ─────────────────────────────────────────────────────────────────────────────

def fuse_signals(
    signal_a: float,
    signal_b: float,
    signal_c: float,
    signal_d: float,
    weights: Dict[str, float] = None,
) -> float:
    """
    Fuse the four signals into raw composite risk score R.
    R = α·A + β·B + γ·C + δ·D
    Returns raw_score_r clamped to [0.0, 1.0].
    """
    w = weights or get_current_weights()
    alpha = w.get("alpha", 0.40)
    beta  = w.get("beta",  0.35)
    gamma = w.get("gamma", 0.15)
    delta = w.get("delta", 0.10)

    a = min(max(signal_a, 0.0), 1.0)
    b = min(max(signal_b, 0.0), 1.0)
    c = min(max(signal_c, 0.0), 1.0)
    d = min(max(signal_d, 0.0), 1.0)

    raw_score = (alpha * a) + (beta * b) + (gamma * c) + (delta * d)
    raw_score_r = round(max(0.0, min(1.0, raw_score)), 4)
    return raw_score_r


# ─────────────────────────────────────────────────────────────────────────────
# M4.2 — Sigmoid Transform & Display Score
# ─────────────────────────────────────────────────────────────────────────────

def sigmoid_transform(raw_score_r: float, scale: float = 6.0, shift: float = 0.35) -> float:
    """
    M4.2 Probabilistic Risk Interpretation:
    Maps raw score R in [0, 1] to calibrated probability P in (0, 1).
    Formula:
        P = 1 / (1 + exp(-scale * (R - shift)))

    Properties (scale=6, shift=0.35):
        R = 0.35  -> P = 0.50  (MEDIUM threshold)
        R = 0.50  -> P ≈ 0.69  (HIGH)
        R = 0.65  -> P ≈ 0.83  (CRITICAL)
    """
    z = -scale * (raw_score_r - shift)
    if z > 700:
        return 0.0
    if z < -700:
        return 1.0
    p = 1.0 / (1.0 + math.exp(z))
    return round(p, 4)


def to_display_score(probability_p: float) -> int:
    """
    Convert calibrated probability P to a 0–100 integer for UI display.
    Example:
        P = 0.974 -> display_score = 97
    """
    return int(round(probability_p * 100))


def classify_band(score: Union[float, int]) -> str:
    """
    Risk band classification supporting both 0-100 display scores and 0.0-1.0 floats:
      - >= 80 (or >= 0.80) -> CRITICAL
      - >= 60 (or >= 0.60) -> HIGH
      - >= 40 (or >= 0.40) -> MEDIUM
      - < 40  (or < 0.40)  -> LOW
    """
    # Normalize if given as a float between 0 and 1
    val = score * 100 if isinstance(score, float) and score <= 1.0 else score
    if val >= 80:
        return "CRITICAL"
    elif val >= 60:
        return "HIGH"
    elif val >= 40:
        return "MEDIUM"
    return "LOW"
