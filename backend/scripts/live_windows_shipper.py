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

# ── Real Windows Feature Collector ───────────────────────────────────────────

_features_cache = None
_features_cache_time = 0
FEATURE_CACHE_TTL = 60  # seconds


def collect_real_features() -> dict:
    """
    Read real Windows behavioral features from Event Logs via PowerShell.
    Falls back to zeros if audit logging is not enabled or permissions denied.

    To enable full logging (run cmd/PowerShell as Administrator once):
      auditpol /set /subcategory:"Logon" /success:enable
      auditpol /set /subcategory:"Logoff" /success:enable
      auditpol /set /subcategory:"File System" /success:enable
      auditpol /set /subcategory:"Process Creation" /success:enable
    """
    global _features_cache, _features_cache_time
    now = time.time()
    if _features_cache and (now - _features_cache_time) < FEATURE_CACHE_TTL:
        return _features_cache.copy()

    zero_features = {
        "login_count": 0, "after_hours_logins": 0, "logoff_count": 0,
        "file_ops_count": 0, "exe_file_count": 0, "http_count": 0,
        "unique_urls": 0, "device_events": 0, "emails_sent": 0,
        "emails_after_hours": 0, "avg_attachments": 0.0,
        "session_ratio": 0.0, "after_hrs_ratio": 0.0
    }

    if sys.platform != "win32":
        return zero_features

    ps_script = r"""
$user = $env:USERNAME
$today = (Get-Date).Date
$tomorrow = $today.AddDays(1)

$secEvents = @()
try {
    $secEvents = Get-WinEvent -FilterHashtable @{
        LogName='Security'; StartTime=$today; EndTime=$tomorrow
    } -ErrorAction SilentlyContinue
} catch {}

$logons = @($secEvents | Where-Object {
    $_.Id -eq 4624 -and $_.Properties[5].Value -like "*$user*"
})
$loginCount = $logons.Count

$afterHrsLogins = @($logons | Where-Object {
    $_.TimeCreated.Hour -lt 8 -or $_.TimeCreated.Hour -ge 18
}).Count

$logoffCount = @($secEvents | Where-Object {
    $_.Id -eq 4634 -and $_.Properties[1].Value -like "*$user*"
}).Count

$fileOpsCount = @($secEvents | Where-Object { $_.Id -eq 4663 }).Count

$exeFileCount = @($secEvents | Where-Object {
    $_.Id -eq 4688 -and $_.Message -like '*.exe*'
}).Count

$deviceEvents = 0
try {
    $deviceEvents = @(Get-WinEvent -FilterHashtable @{
        LogName='Microsoft-Windows-DriverFrameworks-UserMode/Operational'
        StartTime=$today
    } -ErrorAction SilentlyContinue).Count
} catch {}

$sessionRatio  = if ($loginCount -gt 0) { [math]::Round($logoffCount / [math]::Max($loginCount,1), 4) } else { 0 }
$afterHrsRatio = if ($loginCount -gt 0) { [math]::Round($afterHrsLogins / [math]::Max($loginCount,1), 4) } else { 0 }

Write-Output "$loginCount,$afterHrsLogins,$logoffCount,$fileOpsCount,$exeFileCount,$deviceEvents,$sessionRatio,$afterHrsRatio"
"""
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
            capture_output=True, text=True, timeout=15
        )
        parts = result.stdout.strip().split(",")
        if len(parts) >= 8:
            login_count        = int(parts[0]) if parts[0].strip().isdigit() else 0
            after_hours_logins = int(parts[1]) if parts[1].strip().isdigit() else 0
            logoff_count       = int(parts[2]) if parts[2].strip().isdigit() else 0
            file_ops_count     = int(parts[3]) if parts[3].strip().isdigit() else 0
            exe_file_count     = int(parts[4]) if parts[4].strip().isdigit() else 0
            device_events      = int(parts[5]) if parts[5].strip().isdigit() else 0
            session_ratio      = float(parts[6]) if parts[6].strip() else 0.0
            after_hrs_ratio    = float(parts[7]) if parts[7].strip() else 0.0

            features = {
                "login_count": login_count,
                "after_hours_logins": after_hours_logins,
                "logoff_count": logoff_count,
                "file_ops_count": file_ops_count,
                "exe_file_count": exe_file_count,
                "http_count": 0,       # requires proxy/browser connector
                "unique_urls": 0,      # requires proxy/browser connector
                "device_events": device_events,
                "emails_sent": 0,      # requires M365/Gmail connector
                "emails_after_hours": 0,
                "avg_attachments": 0.0,
                "session_ratio": session_ratio,
                "after_hrs_ratio": after_hrs_ratio
            }
            print(f"  [REAL FEATURES] login={login_count} after_hrs={after_hours_logins} "
                  f"logoff={logoff_count} file_ops={file_ops_count} "
                  f"exe={exe_file_count} devices={device_events}")
            _features_cache = features
            _features_cache_time = now
            return features.copy()
    except Exception as e:
        print(f"  [FEATURES] Could not read Event Log ({e}). Using zeros.")

    return zero_features


def is_after_hours() -> bool:
    h = datetime.now().hour
    return h < 8 or h >= 18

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
    drive_type_names = {1: "No Root", 2: "Removable/USB", 3: "Fixed", 4: "Network", 5: "CD-ROM", 6: "RAM Disk"}
    try:
        if sys.platform == "win32":
            import ctypes
            kernel32 = ctypes.windll.kernel32
            bitmask = kernel32.GetLogicalDrives()
            print("  Drive scan results:")
            for letter in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
                if bitmask & 1:
                    drive_path = f"{letter}:\\"
                    drive_type = kernel32.GetDriveTypeW(drive_path)
                    type_name = drive_type_names.get(drive_type, f"Unknown({drive_type})")
                    print(f"    {drive_path}  →  {type_name}")
                    if drive_type == 2:
                        usb_drives.append(drive_path)
                bitmask >>= 1
    except Exception as e:
        print(f"  Scan error: {e}")
    return usb_drives

def send_real_logon():
    """Streams a live Windows Logon event from the active host."""
    print(f"\n🔐 Capturing live Windows Authentication context...")
    features = collect_real_features()
    payload = {
        "user_id": CURRENT_USER,
        "user_email": f"{CURRENT_USER.lower()}@campus.edu",
        "event_type": "vpn_connection",
        "action": "login",
        "device_id": f"WIN-{HOSTNAME}",
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "source_ip": "127.0.0.1",
        "asset_tier": "TIER2",
        "context_indicators": {
            "is_after_hours_access": is_after_hours(),
            "has_recent_data_exfil_alert": False,
            "is_privileged_user": False,
            "is_termination_period": False,
            "has_policy_violation_flag": False
        },
        "features": features,
        "metadata": {
            "os": f"Windows {platform.version()}",
            "logon_type": "Interactive (Console)",
            "event_id": 4624
        }
    }
    print(f"📡 Dispatching to: {API_BASE}/ingestion/events")
    res = post_event("/ingestion/events", payload)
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

    features = collect_real_features()
    features["device_events"] = max(features["device_events"], 1)  # at least this event

    payload = {
        "user_id": CURRENT_USER,
        "event_type": "usb_device",
        "action_type": "device_insert",
        "device_name": f"USB Removable Drive ({drive_letter})",
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "asset_tier": "TIER1",
        "context_indicators": {
            "is_after_hours_access": is_after_hours(),
            "has_recent_data_exfil_alert": True,
            "is_privileged_user": False,
            "is_termination_period": False,
            "has_policy_violation_flag": False
        },
        "features": features,
        "detail": {
            "drive_letter": drive_letter,
            "vendor": "SanDisk",
            "bus_type": "USB_3.0_PnP",
            "host_pc": HOSTNAME
        }
    }
    print(f"📡 Dispatching USB event to: {API_BASE}/ingestion/events")
    res = post_event("/ingestion/events", payload)
    print(f"Server Response ({res.get('status_code')}): {res.get('data') or res.get('error')}")

def send_high_risk_exfiltration():
    """Simulates a high-volume cloud exfiltration event designed to trigger ML detection."""
    print(f"\n🚨 Emulating High-Risk Cloud Data Exfiltration for {CURRENT_USER}...")
    features = collect_real_features()
    # Exfiltration event: override file ops to represent bulk download
    features["file_ops_count"] = max(features["file_ops_count"], 185)
    payload = {
        "user_id": CURRENT_USER,
        "event_type": "file_access",
        "action": "BULK_FILE_DOWNLOAD",
        "resource": "Tier-1 Examination Question Bank & Patient Health Records",
        "file_count": 185,
        "total_bytes": 458920000,
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "destination": "personal_drive_sync",
        "asset_tier": "TIER1",
        "context_indicators": {
            "is_after_hours_access": is_after_hours(),
            "has_recent_data_exfil_alert": True,
            "is_privileged_user": True,
            "is_termination_period": True,
            "has_policy_violation_flag": True
        },
        "features": features
    }
    print(f"📡 Dispatching exfiltration burst to: {API_BASE}/ingestion/events")
    res = post_event("/ingestion/events", payload)
    print(f"Server Response ({res.get('status_code')}): {res.get('data') or res.get('error')}")
    print("\n👉 Check http://localhost:5173/alerts to verify live alert triggering!")

def send_gitlab_repo_clone():
    """Emulates an unusual developer repository bulk-clone event."""
    print(f"\n🦊 Emulating Off-Hours GitLab Codebase Clone Burst for {CURRENT_USER}...")
    features = collect_real_features()
    payload = {
        "user_id": CURRENT_USER,
        "event_type": "code_commit",
        "project": "core-banking-gateway / payment-kernel",
        "action": "git_clone",
        "branches_cloned": ["main", "security-keys", "production-deploy"],
        "timestamp": datetime.utcnow().isoformat() + "Z",
        "client_ip": "182.176.92.14",
        "asset_tier": "TIER1",
        "context_indicators": {
            "is_after_hours_access": is_after_hours(),
            "has_recent_data_exfil_alert": True,
            "is_privileged_user": True,
            "is_termination_period": False,
            "has_policy_violation_flag": False
        },
        "features": features
    }
    print(f"📡 Dispatching to: {API_BASE}/ingestion/events")
    res = post_event("/ingestion/events", payload)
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

    # If no user was passed, ask once and remember for the whole session
    if not args.user:
        typed = input(f"Enter username (press Enter to use '{CURRENT_USER}'): ").strip()
        if typed:
            CURRENT_USER = typed

    interactive_menu()
