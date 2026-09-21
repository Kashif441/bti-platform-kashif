import pytest
from app.workers.log_consumer import normalize_vpn_event, normalize_gitlab_event

def test_normalize_vpn_event():
    payload = {
        "user_email": "test@acme.com",
        "action": "login",
        "device_id": "DVC-102",
        "ip_address": "10.0.8.23",
        "timestamp": "2026-09-10T09:00:00Z"
    }
    normalized = normalize_vpn_event(payload)
    assert normalized["event_type"] == "login"
    assert normalized["resource_identifier"] == "10.0.8.23"
    assert normalized["metadata"]["device_id"] == "DVC-102"

def test_normalize_gitlab_event():
    payload = {
        "user_email": "test@acme.com",
        "event_name": "push",
        "project": "bti-core",
        "repository": "backend",
        "commit_count": 3,
        "timestamp": "2026-09-10T09:00:00Z"
    }
    normalized = normalize_gitlab_event(payload)
    assert normalized["event_type"] == "push"
    assert normalized["resource_identifier"] == "repo:backend"
    assert normalized["metadata"]["commit_count"] == 3
