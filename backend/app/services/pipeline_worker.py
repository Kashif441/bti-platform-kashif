"""
app/services/pipeline_worker.py
Pipeline Worker — wires all signals and calls risk_engine to produce final score.

Called after each event is normalised in normalized_events.
"""
import logging
from sqlalchemy.orm import Session

from app.services.baseline_service import BaselineService
from app.services.risk_engine import (
    compute_context_score, fuse_signals, classify_band, asset_tier_to_signal_d
)

logger = logging.getLogger(__name__)


def process_event_risk(
    db: Session,
    user_id: str,
    signal_a: float,
    asset_tier: str = "TIER3",
    context_indicators: dict = None,
) -> dict:
    """
    Full pipeline: Signal B computation → Signal C → Signal D → Fusion → Band.

    Called by the risk compute endpoint or any upstream consumer.

    Returns:
        Dict with all signals and raw_score_r for persistence.
    """
    if context_indicators is None:
        context_indicators = {}

    # ── Signal B: Baseline deviation ─────────────────────────────────────
    baseline_svc = BaselineService(db)
    try:
        signal_b = baseline_svc.compute_deviation(user_id)
        logger.debug("Signal B for %s: %.4f", user_id, signal_b)
    except Exception as exc:
        logger.warning("Signal B failed for %s (%s) — defaulting to 0.0", user_id, exc)
        signal_b = 0.0

    # ── Signal C: Context score ───────────────────────────────────────────
    signal_c = compute_context_score(context_indicators)

    # ── Signal D: Asset tier weight ───────────────────────────────────────
    signal_d = asset_tier_to_signal_d(asset_tier)

    # ── Fusion ────────────────────────────────────────────────────────────
    raw_score_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
    risk_band   = classify_band(raw_score_r)

    return {
        "signal_a":    signal_a,
        "signal_b":    signal_b,
        "signal_c":    signal_c,
        "signal_d":    signal_d,
        "raw_score_r": raw_score_r,
        "risk_band":   risk_band,
    }
