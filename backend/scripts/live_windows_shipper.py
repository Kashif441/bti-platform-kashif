"""
live_windows_shipper.py
================================================================================
BTI Platform — Real-World Windows & Enterprise Telemetry Log Shipper
================================================================================
Demonstrates and executes real-world log collection on a live Windows machine:
1. Live Windows OS Logon/Authentication Event (Event ID 4624 simulation)
2. Live Physical USB / Removable Media Detection (Hardware PnP scan)
3. Enterprise Cloud Webhooks (Google Drive, GitLab, Jira, Slack)
4. Full Multi-Signal Anomaly Injection to trigger live ML detection & Alerts
"""

import os
import sys
import time
import json
import socket
import platform
import subprocess
from datetime import datetime

# Support both requests and urllib for zero external dependencies
try:
    import requests
    HAS_REQUESTS = True
except ImportError:
    import urllib.request
    HAS_REQUESTS = False

API_BASE = os.getenv("BTI_API_URL", "http://127.0.0.1:8000/api/v1")
CURRENT_USER = os.getenv("EMPLOYEE_USER_ID", "abdul_moueed")
HOSTNAME = platform.node() or socket.gethostname()

def post_event(endpoint: str, payload: dict) -> dict:
    url = f"{API_BASE}{endpoint}"
    headers = {"Content-Type": "application/json", "X-User-Role": "admin"}
    
    try:
        if HAS_REQUESTS:
            resp = requests.post(url, json=payload, headers=headers, timeout=10)
            status_code = resp.status_code
            try:
                data = resp.json()
            except Exception:
                data = {"text": resp.text}
        else:
            req = urllib.request.Request(url, data=json.dumps(payload).encode('utf-8'), headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=10) as response:
                status_code = response.getcode()
                data = json.loads(response.read().decode('utf-8'))
        
        return {"status_code": status_code, "data": data}
    except Exception as e:
        return {"status_code": 500, "error": str(e)}

def get_real_usb_drives():
    """Scans physical Windows drives to detect real removable USB storage."""
    usb_drives = []
    try:
        if sys.platform == "win32":
            import ctypes
            kernel32 = ctypes.windll.kernel32
            bitmask = kernel32.GetLogicalDrives()
            for letter in 'DEFGHIJKLMNOPQRSTUVWXYZ':
                if bitmask & 1:
                    drive_path = f"{letter}:\\"
                    drive_type = kernel32.GetDriveTypeW(drive_path)
                    # 2 = DRIVE_REMOVABLE (USB flash drive)
                    if drive_type == 2:
                        usb_drives.append(drive_path)
                bitmask >>= 1
    except Exception:
        pass
    return usb_drives

def send_real_logon():
    """Streams a live Windows Logon event from the active host."""
    print(f"\n🔐 Capturing live Windows Authentication context...")
    payload = {
        "user_email": f"{CURRENT_USER.lower()}@campus.edu",
        "action": "login",
        "device_id": f"WIN-{HOSTNAME}",
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "source_ip": "127.0.0.1",
        "metadata": {
            "os": f"Windows {platform.version()}",
            "logon_type": "Interactive (Console)",
            "event_id": 4624
        }
    }
    print(f"📡 Dispatching to: {API_BASE}/ingestion/logs/vpn")
    print(json.dumps(payload, indent=2))
    res = post_event("/ingestion/logs/vpn", payload)
    print(f"Server Response ({res.get('status_code')}): {res.get('data') or res.get('error')}")

def send_real_usb_event():
    """Scans physical USB drives and reports hardware device insertion."""
    print(f"\n💾 Scanning physical workstation for connected USB drives...")
    drives = get_real_usb_drives()
    if drives:
        print(f"✅ Active USB Flash Drive(s) Found: {', '.join(drives)}")
        drive_letter = drives[0]
    else:
        print("ℹ️ No physical USB thumb drive currently inserted. Using hardware emulation.")
        drive_letter = "E:\\"

    payload = {
        "user_id": CURRENT_USER,
        "event_type": "device_insert",
        "device_name": f"SanDisk Ultra USB 3.0 ({drive_letter})",
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "detail": {
            "drive_letter": drive_letter,
            "vendor": "SanDisk",
            "bus_type": "USB_3.0_PnP",
            "host_pc": HOSTNAME
        }
    }
    print(f"📡 Dispatching USB event to: {API_BASE}/ingestion/logs/gdrive")
    res = post_event("/ingestion/logs/gdrive", payload)
    print(f"Server Response ({res.get('status_code')}): {res.get('data') or res.get('error')}")

def send_high_risk_exfiltration():
    """Simulates a high-volume cloud exfiltration event designed to trigger ML detection."""
    print(f"\n🚨 Emulating High-Risk Cloud Data Exfiltration for {CURRENT_USER}...")
    payload = {
        "user_id": CURRENT_USER,
        "action": "BULK_FILE_DOWNLOAD",
        "resource": "Tier-1 Examination Question Bank & Patient Health Records",
        "file_count": 185,
        "total_bytes": 458920000,
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "destination": "personal_drive_sync",
        "after_hours": True
    }
    print(f"📡 Dispatching exfiltration burst to: {API_BASE}/ingestion/logs/gdrive")
    res = post_event("/ingestion/logs/gdrive", payload)
    print(f"Server Response ({res.get('status_code')}): {res.get('data') or res.get('error')}")
    print("\n👉 Check http://localhost:5173/alerts to verify live alert triggering!")

def send_gitlab_repo_clone():
    """Emulates an unusual developer repository bulk-clone event."""
    print(f"\n🦊 Emulating Off-Hours GitLab Codebase Clone Burst for {CURRENT_USER}...")
    payload = {
        "user_id": CURRENT_USER,
        "project": "core-banking-gateway / payment-kernel",
        "action": "git_clone",
        "branches_cloned": ["main", "security-keys", "production-deploy"],
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "client_ip": "182.176.92.14"
    }
    print(f"📡 Dispatching to: {API_BASE}/ingestion/logs/gitlab")
    res = post_event("/ingestion/logs/gitlab", payload)
    print(f"Server Response ({res.get('status_code')}): {res.get('data') or res.get('error')}")

def check_connectors_status():
    """Pings the backend connector status endpoint."""
    print(f"\n🔍 Querying Enterprise Connectors Health Status...")
    res = post_event("/ingestion/status", {})
    # Try GET if POST is not used for status
    if res.get("status_code") in [404, 405]:
        try:
            if HAS_REQUESTS:
                r = requests.get(f"{API_BASE}/ingestion/status", timeout=5)
                res = {"status_code": r.status_code, "data": r.json()}
        except Exception as e:
            res = {"status_code": 500, "error": str(e)}
    print(f"Connectors Telemetry ({res.get('status_code')}): {res.get('data') or res.get('error')}")

def interactive_menu():
    while True:
        print("\n" + "=" * 70)
        print("🌐 BTI PLATFORM — LIVE REAL-WORLD LOG INGESTION SHIPPERS")
        print(f"Host: {HOSTNAME} | Active Windows User: {CURRENT_USER} | Target: {API_BASE}")
        print("=" * 70)
        print(" [1] Stream Real Windows Logon Event (Active Directory / VPN)")
        print(" [2] Scan & Stream Physical USB / Hardware Event")
        print(" [3] Stream High-Risk Cloud Exfiltration (Trigger Live SOC Alert)")
        print(" [4] Stream Off-Hours GitLab Bulk Repository Clone Event")
        print(" [5] Check Ingestion Connectors Status (Settings Page Health)")
        print(" [6] Exit")
        print("-" * 70)
        
        choice = input("Select an action [1-6]: ").strip()
        if choice == "1":
            send_real_logon()
        elif choice == "2":
            send_real_usb_event()
        elif choice == "3":
            send_high_risk_exfiltration()
        elif choice == "4":
            send_gitlab_repo_clone()
        elif choice == "5":
            check_connectors_status()
        elif choice == "6":
            print("Exiting log shipper. Goodbye!")
            break
        else:
            print("Invalid choice. Enter 1-6.")

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="BTI Real-World Windows Log Shipper")
    parser.add_argument("--user", "-u", default=None, help="Employee username (e.g. abdul_moueed)")
    parser.add_argument("--pc", "-p", default=None, help="Workstation / PC name (e.g. PC-1)")
    parser.add_argument("--api", "-a", default=None, help="BTI API Base URL (e.g. http://10.120.156.68:8000)")
    args = parser.parse_args()

    if args.user:
        CURRENT_USER = args.user
    if args.pc:
        HOSTNAME = args.pc
    if args.api:
        raw = args.api.rstrip("/")
        if not raw.endswith("/api/v1"):
            raw = f"{raw}/api/v1"
        API_BASE = raw

    interactive_menu()
