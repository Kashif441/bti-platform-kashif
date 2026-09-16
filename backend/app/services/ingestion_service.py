# backend/app/services/ingestion_service.py
from datetime import datetime
from typing import Optional
import json

def normalize_event(raw_event: dict, source: str) -> dict:
    """
    Normalize a raw event from any connector into the unified schema
    for normalized_events table.
    """
    return {
        "source":      source,                        # 'vpn', 'gitlab', 'gdrive', etc.
        "user_id":     raw_event.get("user_id") or raw_event.get("user"),
        "event_type":  raw_event.get("event_type", "unknown"),
        "timestamp":   raw_event.get("timestamp", datetime.utcnow().isoformat()),
        "ip_address":  raw_event.get("ip_address"),
        "asset_id":    raw_event.get("asset_id"),
        "detail":      json.dumps(raw_event),          # full raw payload as JSONB
        "risk_hint":   _compute_risk_hint(raw_event, source),
    }

def _compute_risk_hint(event: dict, source: str) -> float:
    """Lightweight risk hint (0.0 to 1.0) before full ML scoring."""
    score = 0.0
    hour = datetime.utcnow().hour
    if hour < 8 or hour >= 18:
        score += 0.2     # after hours
    if source in ("vpn",):
        score += 0.1     # VPN events slightly elevated
    if event.get("event_type") in ("file_delete", "mass_download", "admin_access"):
        score += 0.4
    return min(score, 1.0)
