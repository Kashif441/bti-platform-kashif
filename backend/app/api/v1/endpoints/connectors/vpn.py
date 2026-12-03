"""
connectors/vpn.py
VPN connector - two endpoints:

  POST /connectors/vpn               - direct from agent scripts (OpenVPN, WireGuard hooks, etc.)
  POST /connectors/vpn/webhook       - generic webhook receiver for cloud VPN providers

Supported webhook providers (auto-detected from payload shape):
  • Tailscale    - events[] array with type like "user.login.success"
  • Cloudflare Zero Trust (logpush) - JSON lines with UserEmail + Action fields
  • Perimeter81  - "event_type" field with "vpn.session.start/end"
  • NordLayer    - "type": "USER_CONNECTED" / "USER_DISCONNECTED"
  • Generic      - any payload with user/action/ip fields

Admin setup:
  1. Point VPN webhook URL to: https://<ngrok>/api/v1/connectors/vpn/webhook?provider=<name>
  2. Set X-Webhook-Secret header in the VPN dashboard to match VPN_WEBHOOK_SECRET env var
"""
import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event, commit_with_outbox
from app.models.event import NormalizedEvent
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.connector_utils import touch_connector, require_connector_secret
from app.services.access import require_activity_viewer, agent_identity

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Connector - VPN"])


# Known internal IP ranges - connections from outside these are flagged
_INTERNAL_PREFIXES = ("10.", "192.168.", "172.16.", "172.17.", "172.18.",
                      "172.19.", "172.20.", "172.21.", "172.22.", "172.23.",
                      "172.24.", "172.25.", "172.26.", "172.27.", "172.28.",
                      "172.29.", "172.30.", "172.31.")


def _after_hours() -> bool:
    h = datetime.now(timezone.utc).hour
    return h < 8 or h >= 18


def _is_external(ip: str) -> bool:
    return ip and not any(ip.startswith(p) for p in _INTERNAL_PREFIXES)


@router.get("/vpn/activity/{user_id}")
async def get_vpn_activity(user_id: str, limit: int = 20, db: Session = Depends(get_db),
                           current_user: User = Depends(get_current_user)):
    """Return recent VPN connect/disconnect events for a user."""
    require_activity_viewer(current_user, user_id)
    events = (
        db.query(NormalizedEvent)
        .filter(NormalizedEvent.user_id == user_id, NormalizedEvent.event_type == "vpn_connection")
        .order_by(NormalizedEvent.timestamp.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id":         e.id,
            "action":     e.action_type,
            "client_ip":  (e.detail or {}).get("client_ip", ""),
            "gateway":    (e.detail or {}).get("gateway", ""),
            "location":   (e.detail or {}).get("location", ""),
            "external":   (e.detail or {}).get("external", False),
            "timestamp":  e.timestamp.isoformat() if e.timestamp else None,
        }
        for e in events
    ]


@router.post("/vpn", status_code=202)
async def vpn_event(payload: dict, db: Session = Depends(get_db),
                    x_agent_token: Optional[str] = Header(None),
                    x_webhook_secret: Optional[str] = Header(None)):
    """
    Accept VPN connect/disconnect events.
    Expected payload:
    {
        "user_id": "john",           # username / CN from VPN cert
        "action": "connect",         # "connect" | "disconnect"
        "client_ip": "203.0.113.5",  # user's real IP before tunnel
        "server_ip": "10.0.0.1",     # VPN server IP (optional)
        "vpn_gateway": "vpn.company.com",
        "duration_seconds": 3600,    # for disconnect events
        "bytes_in": 1048576,
        "bytes_out": 204800,
        "location": "PK"             # ISO country code (optional)
    }
    """
    if x_webhook_secret:
        require_connector_secret(db, "vpn", x_webhook_secret)
        owner = None
    else:
        owner = agent_identity(db, x_agent_token)
    user_id = owner or str(payload.get("user_id") or payload.get("username") or "unknown")
    action = (payload.get("action") or "connect").upper()
    client_ip = str(payload.get("client_ip") or payload.get("remote_ip") or "")
    gateway = str(payload.get("vpn_gateway") or payload.get("server", ""))
    duration = int(payload.get("duration_seconds") or 0)
    bytes_in = int(payload.get("bytes_in") or 0)
    bytes_out = int(payload.get("bytes_out") or 0)
    location = str(payload.get("location") or "")
    after_hrs = _after_hours()
    external = _is_external(client_ip)

    features = {
        # VPN-native features (stored in pipeline / used by rules)
        "vpn_login_count":     int(action == "CONNECT"),
        "vpn_logout_count":    int(action == "DISCONNECT"),
        "off_hours_login":     int(after_hrs),
        "external_ip_login":   int(external),
        "vpn_session_seconds": duration,
        "bytes_transferred_in":  bytes_in,
        "bytes_transferred_out": bytes_out,
        "foreign_location":    int(location not in ("", "PK", "US", "GB")),
        # Mapped to XGBoost / baseline feature names so VPN data feeds the ML model
        "login_count":        int(action == "CONNECT"),
        "logoff_count":       int(action == "DISCONNECT"),
        "after_hours_logins": int(after_hrs and action == "CONNECT"),
        "device_events":      1,
        "after_hrs_ratio":    1.0 if after_hrs else 0.0,
        # VPN-specific features (new in xgb_v2)
        "external_ip_login":  int(external and action == "CONNECT"),
        "foreign_location":   int(location not in ("", "PK", "US", "GB")),
        "vpn_after_hours":    int(external and after_hrs and action == "CONNECT"),
    }

    # High risk: external IP + after hours → TIER1
    asset_tier = "TIER1" if (external and after_hrs) else ("TIER2" if external else "TIER3")

    _event_id = str(uuid.uuid4())
    event = NormalizedEvent(
        source="vpn",
        event_id=_event_id,
        user_id=user_id,
        event_type="vpn_connection",
        action_type=action,
        destination_ip=client_ip[:45] if client_ip else None,
        bytes_transferred=bytes_in + bytes_out,
        detail={
            "client_ip": client_ip,
            "gateway": gateway,
            "location": location,
            "duration_seconds": duration,
            "external": external,
        },
    )
    db.add(event)
    db.flush()
    commit_with_outbox(db, {
        "user_id":  user_id,
        "event_id": _event_id,
        "features": features,
        "context_indicators": {"is_after_hours_access": after_hrs},
        "event_type": "vpn_connection",
        "asset_tier": asset_tier,
    }, "vpn", user_id, _event_id, event.id)
    db.refresh(event)

    touch_connector(db, "vpn")
    logger.info(f"VPN [{action}] user={user_id} ip={client_ip} external={external} event_id={event.id}")
    return {"status": "accepted", "event_id": event.id, "risk_tier": asset_tier}


# ── Webhook receiver ──────────────────────────────────────────────────────────

def _normalize_tailscale(events: list) -> list:
    """Tailscale webhook: events[] array with type like nodeCreated, user.login.success"""
    CONNECT_TYPES = {"nodecreated", "nodeapproved", "nodesigned", "usercreated",
                     "user.login.success", "user.login", "nodeconnected"}
    DISCONNECT_TYPES = {"nodedeleted", "user.logout", "nodedisconnected"}

    rows = []
    for ev in events:
        t = (ev.get("type") or "").lower()
        data = ev.get("data", {})

        if t in CONNECT_TYPES or "login" in t or "connect" in t or "creat" in t or "approv" in t:
            action = "connect"
        elif t in DISCONNECT_TYPES or "logout" in t or "disconnect" in t or "delet" in t or "expir" in t:
            action = "disconnect"
        else:
            continue

        rows.append({
            "user_id":   (data.get("loginName") or data.get("userName") or
                          data.get("actor") or data.get("name") or "unknown"),
            "action":    action,
            "client_ip": data.get("srcIP") or data.get("remoteIP") or data.get("ip") or "",
            "gateway":   data.get("tailnet") or "Tailscale",
            "location":  data.get("country") or "",
        })
    return rows


def _normalize_cloudflare(payload: dict) -> list:
    """Cloudflare Zero Trust logpush: single JSON with UserEmail + Action"""
    action_raw = str(payload.get("Action") or payload.get("action") or "").lower()
    action = "connect" if action_raw in ("connect", "login", "start", "1", "true") else "disconnect"
    return [{
        "user_id":   payload.get("UserEmail") or payload.get("Email") or payload.get("user") or "unknown",
        "action":    action,
        "client_ip": payload.get("ClientIP") or payload.get("IP") or "",
        "gateway":   payload.get("GatewayName") or "Cloudflare Zero Trust",
        "location":  payload.get("Country") or "",
    }]


def _normalize_perimeter81(payload: dict) -> list:
    """Perimeter81: event_type = vpn.session.start / vpn.session.end"""
    et = str(payload.get("event_type") or "").lower()
    action = "connect" if "start" in et or "connect" in et else "disconnect"
    user = (payload.get("user") or {})
    return [{
        "user_id":   user.get("email") or user.get("name") or payload.get("user_id") or "unknown",
        "action":    action,
        "client_ip": payload.get("client_ip") or payload.get("ip") or "",
        "gateway":   payload.get("gateway") or "Perimeter81",
        "location":  payload.get("country") or "",
    }]


def _normalize_nordlayer(payload: dict) -> list:
    """NordLayer: type = USER_CONNECTED / USER_DISCONNECTED"""
    t = str(payload.get("type") or "").upper()
    action = "connect" if "CONNECT" in t else "disconnect" if "DISCONNECT" in t else None
    if not action:
        return []
    return [{
        "user_id":   payload.get("email") or payload.get("username") or "unknown",
        "action":    action,
        "client_ip": payload.get("ip_address") or payload.get("client_ip") or "",
        "gateway":   payload.get("server") or "NordLayer",
        "location":  payload.get("country") or "",
    }]


def _normalize_generic(payload: dict) -> list:
    """Fallback: any payload with user/action/ip fields"""
    action_raw = str(payload.get("action") or payload.get("event") or "connect").lower()
    action = "connect" if any(k in action_raw for k in ("connect", "login", "start", "up")) else "disconnect"
    return [{
        "user_id":   (payload.get("user_id") or payload.get("user") or
                      payload.get("username") or payload.get("email") or "unknown"),
        "action":    action,
        "client_ip": payload.get("client_ip") or payload.get("ip") or payload.get("remote_ip") or "",
        "gateway":   payload.get("gateway") or payload.get("vpn") or "Generic VPN",
        "location":  payload.get("location") or payload.get("country") or "",
    }]


def _auto_detect_provider(payload: dict) -> str:
    """Guess provider from payload shape when ?provider= not set."""
    if "tailnet" in payload or (isinstance(payload.get("events"), list) and
                                 any("." in str(e.get("type", "")) for e in payload.get("events", []))):
        return "tailscale"
    if "UserEmail" in payload or "GatewayName" in payload:
        return "cloudflare"
    if str(payload.get("event_type", "")).startswith("vpn."):
        return "perimeter81"
    if str(payload.get("type", "")).startswith("USER_"):
        return "nordlayer"
    return "generic"


async def _ingest_vpn_rows(rows: list, db: Session):
    results = []
    for row in rows:
        user_id   = str(row["user_id"])
        action    = row["action"].upper()
        client_ip = str(row["client_ip"])
        gateway   = str(row["gateway"])
        location  = str(row["location"])
        after_hrs = _after_hours()
        external  = _is_external(client_ip)

        features = {
            "vpn_login_count":    int(action == "CONNECT"),
            "vpn_logout_count":   int(action == "DISCONNECT"),
            "off_hours_login":    int(after_hrs),
            "external_ip_login":  int(external),
            "foreign_location":   int(location not in ("", "PK", "US", "GB")),
            # ML model feature mapping
            "login_count":        int(action == "CONNECT"),
            "logoff_count":       int(action == "DISCONNECT"),
            "after_hours_logins": int(after_hrs and action == "CONNECT"),
            "device_events":      1,
            "after_hrs_ratio":    1.0 if after_hrs else 0.0,
            # VPN-specific features (xgb_v2)
            "external_ip_login":  int(external and action == "CONNECT"),
            "foreign_location":   int(location not in ("", "PK", "US", "GB")),
            "vpn_after_hours":    int(external and after_hrs and action == "CONNECT"),
        }
        asset_tier = "TIER1" if (external and after_hrs) else ("TIER2" if external else "TIER3")

        _event_id = str(uuid.uuid4())
        event = NormalizedEvent(
            source="vpn",
            event_id=_event_id,
            user_id=user_id,
            event_type="vpn_connection",
            action_type=action,
            destination_ip=client_ip[:45] if client_ip else None,
            detail={"client_ip": client_ip, "gateway": gateway, "location": location, "external": external},
        )
        db.add(event)
        db.flush()
        commit_with_outbox(db, {
            "user_id":  user_id,
            "event_id": _event_id,
            "features": features,
            "context_indicators": {"is_after_hours_access": after_hrs},
            "event_type": "vpn_connection",
            "asset_tier": asset_tier,
        }, "vpn", user_id, _event_id, event.id)
        db.refresh(event)
        logger.info(f"VPN webhook [{action}] user={user_id} ip={client_ip} provider={gateway} event_id={event.id}")
        results.append({"event_id": event.id, "user_id": user_id, "action": action, "risk_tier": asset_tier})
    return results


@router.post("/vpn/webhook", status_code=202)
async def vpn_webhook(
    request: Request,
    provider: Optional[str] = None,
    x_webhook_secret: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    """
    Generic VPN webhook receiver.

    Query param:  ?provider=tailscale|cloudflare|perimeter81|nordlayer|generic
                  (auto-detected if omitted)

    Header:       X-Webhook-Secret: <VPN_WEBHOOK_SECRET env var>
                  (skip header check if env var is empty)

    Admin setup:
      1. In your VPN dashboard, set webhook URL to:
           https://<ngrok-or-domain>/api/v1/connectors/vpn/webhook?provider=<name>
      2. Set X-Webhook-Secret to the same value as VPN_WEBHOOK_SECRET in .env
    """
    require_connector_secret(db, "vpn", x_webhook_secret)
    payload = await request.json()

    # Detect provider
    prov = (provider or "").lower() or _auto_detect_provider(payload)

    # Normalize to common rows
    if prov == "tailscale":
        events = payload.get("events", [payload])
        rows = _normalize_tailscale(events)
    elif prov == "cloudflare":
        rows = _normalize_cloudflare(payload)
    elif prov == "perimeter81":
        rows = _normalize_perimeter81(payload)
    elif prov == "nordlayer":
        rows = _normalize_nordlayer(payload)
    else:
        rows = _normalize_generic(payload)

    if not rows:
        return {"status": "ignored", "reason": "no actionable events in payload"}

    results = await _ingest_vpn_rows(rows, db)
    touch_connector(db, "vpn")
    return {"status": "accepted", "provider": prov, "events_ingested": len(results), "events": results}
