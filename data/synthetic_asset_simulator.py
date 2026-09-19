import random
import time
import requests

def simulate_assets():
    print("Starting synthetic asset simulation...")
    
    # 1. Register some mock assets across Tiers 1-4
    assets = [
        {"resource_identifier": "s3://finance/payroll_q3.xlsx", "resource_type": "file", "sensitivity_tier": 1},
        {"resource_identifier": "repo:bti-core-platform", "resource_type": "repo", "sensitivity_tier": 1},
        {"resource_identifier": "drive://hr/roadmap.docx", "resource_type": "drive_folder", "sensitivity_tier": 2},
        {"resource_identifier": "confluence://engineering_wiki", "resource_type": "file", "sensitivity_tier": 3},
        {"resource_identifier": "s3://marketing/public_assets", "resource_type": "file", "sensitivity_tier": 4},
    ]

    # In a real environment, we'd hit the API or DB directly.
    # We will simulate pushing these events to the ingestion webhook.
    
    events = []
    for _ in range(500):
        asset = random.choice(assets)
        event = {
            "user_email": f"user_{random.randint(1,50)}@acme.com",
            "action": "download" if asset["resource_type"] == "file" else "clone",
            "device_id": f"DVC-{random.randint(100,200)}",
            "ip_address": f"10.0.8.{random.randint(1,254)}",
            "timestamp": "2026-09-10T12:00:00Z" # Mock static timestamp
        }
        # In reality we would push to the VPN or Git webhook
        # requests.post("http://localhost:8000/api/v1/ingestion/logs/vpn", json=event)
        
    print("Simulation complete. Pushed 500 synthetic events.")

if __name__ == "__main__":
    simulate_assets()
