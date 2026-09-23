"""
app/services/asset_service.py
M1.1 Asset tier lookup for the ML pipeline.
"""
import logging
from typing import Any, Dict

logger = logging.getLogger("bti.asset_service")

# Maps asset_type keywords to their default Signal-D tier
_TYPE_TIER_MAP = {
    "database":       1,
    "db":             1,
    "file_server":    1,
    "fileserver":     1,
    "hr_system":      1,
    "payroll":        1,
    "source_code":    1,
    "git":            1,
    "vpn":            2,
    "workstation":    2,
    "laptop":         2,
    "email":          2,
    "mail":           2,
    "cloud_storage":  2,
    "s3":             2,
    "printer":        3,
    "meeting_room":   3,
    "iot":            3,
}


def get_asset_tier_for_event(event_data: Dict[str, Any]) -> int:
    """
    Returns integer tier (1-4) for the asset associated with an event.

    Lookup order:
    1. asset_tier field on the event (e.g. 'TIER1' or 1)
    2. DB look-up of the asset by asset_id field
    3. asset_type keyword mapping
    4. Default TIER2
    """
    # 1. Event already carries tier
    raw = event_data.get("asset_tier") or event_data.get("features", {}).get("asset_tier_max")
    if raw is not None:
        if isinstance(raw, int):
            return raw
        s = str(raw).upper()
        if s.startswith("TIER") and s[4:].isdigit():
            return int(s[4:])
        if str(raw).isdigit():
            return int(raw)

    # 2. DB look-up
    asset_id = event_data.get("asset_id")
    if asset_id:
        try:
            from app.core.database import SessionLocal
            from app.models.asset import AssetRegistry
            db = SessionLocal()
            try:
                asset = db.query(AssetRegistry).filter(AssetRegistry.id == int(asset_id)).first()
                if asset:
                    return int(asset.tier)
            finally:
                db.close()
        except Exception as e:
            logger.debug(f"Asset DB lookup failed for asset_id={asset_id}: {e}")

    # 3. Keyword mapping
    asset_type = str(event_data.get("asset_type", "")).lower()
    for keyword, tier in _TYPE_TIER_MAP.items():
        if keyword in asset_type:
            return tier

    # 4. Default
    return 2
