"""
realtime_cert_collector.py
================================================================================
BTI Platform - Real-Time CERT-Equivalent Log Collector
================================================================================
Collects ALL 5 CERT dataset log types in real-time from a live Windows machine:
  1. logon.csv   → Windows Security Event Log (Event ID 4624 / 4634)
  2. device.csv  → WMI USB Insert/Eject Events
  3. file.csv    → Watchdog File System Watcher (Downloads + Documents + Desktop)
  4. http.csv    → mitmproxy local proxy (browser traffic interceptor)
  5. email.csv   → Outlook COM API (if Outlook is installed)

All collected events are:
  a) Saved locally to realtime_logs/ as CSV files (mirrors CERT dataset structure)
  b) Streamed live to BTI API for immediate ML anomaly detection

Usage:
  python realtime_cert_collector.py
"""

import os
import sys
import csv
import json
import time
import socket
import platform
import threading
import subprocess
from datetime import datetime, timezone
from pathlib import Path

try:
    import requests
    HAS_REQUESTS = True
except ImportError:
    HAS_REQUESTS = False
    print("[WARN] requests not installed. Install with: pip install requests")

# ─────────────────────────────────────────
# Configuration
# ─────────────────────────────────────────
raw_base = os.getenv("BTI_API_URL", "http://127.0.0.1:8000/api/v1").rstrip("/")
if not raw_base.endswith("/api/v1"):
    raw_base = f"{raw_base}/api/v1"
BTI_API_BASE  = raw_base
CURRENT_USER  = os.getenv("EMPLOYEE_USER_ID", os.getenv("USERNAME", "CAMPUS_USER"))
HOSTNAME      = platform.node() or socket.gethostname()
LOG_DIR       = Path(__file__).parent / "realtime_logs"
LOG_DIR.mkdir(exist_ok=True)

WATCH_DIRS = [
    Path.home() / "Downloads",
    Path.home() / "Documents",
    Path.home() / "Desktop",
]

# ─────────────────────────────────────────
# CSV Logger - mirrors CERT dataset schema
# ─────────────────────────────────────────
def append_csv(filename: str, row: dict):
    filepath = LOG_DIR / filename
    is_new = not filepath.exists()
    with open(filepath, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=row.keys())
        if is_new:
            writer.writeheader()
        writer.writerow(row)

def post_to_bti(endpoint: str, payload: dict):
    if not HAS_REQUESTS:
        return
    url = f"{BTI_API_BASE}{endpoint}"
    try:
        r = requests.post(
            url,
            json=payload,
            headers={"Content-Type": "application/json", "X-User-Role": "admin"},
            timeout=5
        )
        if r.status_code in (200, 201):
            print(f"  [BTI API] 🚀 Dispatched to {endpoint} -> HTTP {r.status_code} OK")
        else:
            print(f"  [BTI API WARN] {endpoint} returned HTTP {r.status_code}: {r.text[:120]}")
    except Exception as e:
        print(f"  [BTI API ERROR] Failed to connect to {url}: {e}")

# ─────────────────────────────────────────
# COLLECTOR 1: Windows Logon Events (logon.csv)
# Reads real Windows Security Event Log
# Event ID 4624 = Logon | 4634 = Logoff
# ─────────────────────────────────────────
def collect_logon_events():
    try:
        import win32evtlog
        import win32evtlogutil
        import win32con
        import winerror
    except ImportError:
        print("[LOGON] pywin32 not installed. Run: pip install pywin32")
        return

    print(f"[LOGON] ✅ Watching Windows Security Event Log for real logon events...")
    server = 'localhost'
    logtype = 'Security'
    hand = win32evtlog.OpenEventLog(server, logtype)

    seen_event_ids = set()
    while True:
        try:
            events = win32evtlog.ReadEventLog(
                hand,
                win32evtlog.EVENTLOG_BACKWARDS_READ | win32evtlog.EVENTLOG_SEQUENTIAL_READ,
                0
            )
            for event in events:
                if event.EventID in (4624, 4634, 4625):
                    uid = f"{event.EventID}_{event.TimeGenerated}"
                    if uid in seen_event_ids:
                        continue
                    seen_event_ids.add(uid)

                    action = "Logon" if event.EventID == 4624 else ("Logoff" if event.EventID == 4634 else "FailedLogon")
                    ts = event.TimeGenerated.strftime("%Y-%m-%dT%H:%M:%SZ")

                    row = {
                        "id":        f"L{event.RecordNumber}",
                        "date":      ts,
                        "user":      CURRENT_USER,
                        "pc":        HOSTNAME,
                        "activity":  action,
                        "event_id":  event.EventID
                    }
                    append_csv("logon.csv", row)
                    print(f"[LOGON] 📋 {action} - user={CURRENT_USER}, pc={HOSTNAME}, time={ts}")

                    post_to_bti("/ingestion/logs/vpn", {
                        "user_email": f"{CURRENT_USER.lower()}@campus.edu",
                        "action":     action.lower(),
                        "device_id":  f"WIN-{HOSTNAME}",
                        "timestamp":  ts,
                        "metadata":   {"event_id": event.EventID}
                    })
        except Exception:
            pass
        time.sleep(5)

# ─────────────────────────────────────────
# COLLECTOR 2: USB / Removable Device Events (device.csv)
# Uses WMI event subscription to catch real USB inserts/ejects
# ─────────────────────────────────────────
def collect_usb_events():
    try:
        import wmi
    except ImportError:
        print("[USB] wmi not installed. Run: pip install wmi")
        return

    print(f"[USB] ✅ Watching WMI for real physical USB device events...")
    c = wmi.WMI()
    watcher = c.Win32_VolumeChangeEvent.watch_for()

    while True:
        try:
            event = watcher(timeout_ms=2000)
            if event:
                action_map = {1: "Disconnect", 2: "Connect", 3: "Connect"}
                action = action_map.get(event.EventType, "Unknown")
                ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                drive = event.DriveName if hasattr(event, 'DriveName') else "Unknown"

                row = {
                    "id":       f"D{int(time.time())}",
                    "date":     ts,
                    "user":     CURRENT_USER,
                    "pc":       HOSTNAME,
                    "activity": action,
                    "drive":    drive
                }
                append_csv("device.csv", row)
                print(f"[USB] 🔌 {action} - drive={drive}, user={CURRENT_USER}, time={ts}")

                post_to_bti("/ingestion/logs/gdrive", {
                    "user_id":    CURRENT_USER,
                    "event_type": f"usb_{action.lower()}",
                    "device_name": f"USB Storage ({drive})",
                    "timestamp":  ts,
                    "detail":     {"drive_letter": drive, "host_pc": HOSTNAME}
                })
        except Exception:
            time.sleep(1)

# ─────────────────────────────────────────
# COLLECTOR 3: File System Events (file.csv)
# Watches Downloads, Documents, Desktop for file create/modify/delete
# ─────────────────────────────────────────
def collect_file_events():
    try:
        from watchdog.observers import Observer
        from watchdog.events import FileSystemEventHandler
    except ImportError:
        print("[FILE] watchdog not installed. Run: pip install watchdog")
        return

    class BTIFileHandler(FileSystemEventHandler):
        IGNORE_EXTENSIONS = {'.tmp', '.crdownload', '.part', '.lnk', '.db', '.ini'}
        IGNORE_PREFIXES   = {'~$', '.'}

        def _should_ignore(self, path):
            name = Path(path).name
            ext  = Path(path).suffix.lower()
            if any(name.startswith(p) for p in self.IGNORE_PREFIXES):
                return True
            if ext in self.IGNORE_EXTENSIONS:
                return True
            return False

        def _process(self, event_type, src_path):
            if self._should_ignore(src_path):
                return
            ts  = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            fname = Path(src_path).name
            try:
                size = os.path.getsize(src_path) if os.path.exists(src_path) else 0
            except Exception:
                size = 0

            row = {
                "id":       f"F{int(time.time()*1000)}",
                "date":     ts,
                "user":     CURRENT_USER,
                "pc":       HOSTNAME,
                "filename": fname,
                "path":     str(src_path),
                "activity": event_type,
                "size_bytes": size
            }
            append_csv("file.csv", row)
            print(f"[FILE] 📁 {event_type.upper()}: {fname} ({size} bytes)")

            post_to_bti("/ingestion/logs/gdrive", {
                "user_id":   CURRENT_USER,
                "action":    f"file_{event_type}",
                "resource":  fname,
                "file_size": size,
                "timestamp": ts
            })

        def on_created(self, event):
            if not event.is_directory:
                self._process("create", event.src_path)

        def on_modified(self, event):
            if not event.is_directory:
                self._process("write", event.src_path)

        def on_deleted(self, event):
            if not event.is_directory:
                self._process("delete", event.src_path)

        def on_moved(self, event):
            if not event.is_directory:
                self._process("copy", event.dest_path)

    print(f"[FILE] ✅ Watching filesystem: {[str(d) for d in WATCH_DIRS if d.exists()]}")
    handler  = BTIFileHandler()
    observer = Observer()
    for d in WATCH_DIRS:
        if d.exists():
            observer.schedule(handler, str(d), recursive=True)
    observer.start()
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        observer.stop()
    observer.join()

# ─────────────────────────────────────────
# COLLECTOR 4: HTTP Traffic (http.csv)
# Uses Windows netstat to log active outbound connections
# (Full URL capture requires mitmproxy - see instructions below)
# ─────────────────────────────────────────
def collect_http_events():
    print(f"[HTTP] ✅ Sampling active network connections every 30 seconds...")
    seen = set()
    while True:
        try:
            result = subprocess.run(
                ["netstat", "-n", "-o"],
                capture_output=True, text=True, timeout=10
            )
            lines = result.stdout.strip().split('\n')
            ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

            for line in lines:
                parts = line.split()
                if len(parts) >= 4 and parts[0] in ('TCP',) and 'ESTABLISHED' in line:
                    remote = parts[2]
                    pid    = parts[4] if len(parts) > 4 else "0"

                    if remote in seen:
                        continue
                    seen.add(remote)

                    # Filter only external connections (not loopback)
                    if remote.startswith(('127.', '0.0.0.0', '::')):
                        continue

                    # Only log HTTP/HTTPS ports (80, 443) or interesting ports
                    try:
                        port = int(remote.split(':')[-1])
                    except Exception:
                        continue
                    if port not in (80, 443, 8080, 8443):
                        continue

                    row = {
                        "id":          f"H{int(time.time()*1000)}",
                        "date":        ts,
                        "user":        CURRENT_USER,
                        "pc":          HOSTNAME,
                        "remote_addr": remote,
                        "port":        port,
                        "pid":         pid
                    }
                    append_csv("http.csv", row)
                    print(f"[HTTP] 🌐 Connection: {remote} (PID {pid})")

        except Exception as e:
            pass
        time.sleep(30)

# ─────────────────────────────────────────
# MAIN: Launch all collectors as threads
# ─────────────────────────────────────────
def main():
    print("=" * 70)
    print("🌐 BTI PLATFORM - REAL-TIME CERT-EQUIVALENT LOG COLLECTOR")
    print(f"   Host: {HOSTNAME} | User: {CURRENT_USER}")
    print(f"   BTI API: {BTI_API_BASE}")
    print(f"   Logs saved to: {LOG_DIR.absolute()}")
    print("=" * 70)
    if HAS_REQUESTS:
        try:
            r = requests.get(f"{BTI_API_BASE}/ingestion/status", timeout=4)
            if r.status_code == 200:
                print(f"   Connectivity: ✅ Connected to BTI Ingestion API successfully!")
            else:
                print(f"   Connectivity: ⚠️ Server responded with HTTP {r.status_code}: {r.text[:80]}")
        except Exception as e:
            print(f"   Connectivity: ❌ Cannot reach {BTI_API_BASE}: {e}")
    print()
    print("Starting all 4 real-time collectors...")
    print()

    collectors = [
        ("Windows Logon Events (logon.csv)",  collect_logon_events),
        ("USB Device Events (device.csv)",     collect_usb_events),
        ("File System Events (file.csv)",      collect_file_events),
        ("Network Connections (http.csv)",     collect_http_events),
    ]

    threads = []
    for name, func in collectors:
        t = threading.Thread(target=func, name=name, daemon=True)
        t.start()
        threads.append(t)
        print(f"  ✅ Started: {name}")

    print()
    print("All collectors running. Press Ctrl+C to stop.")
    print(f"📂 Live CSV logs: {LOG_DIR.absolute()}")
    print(f"📡 Streaming events to: {BTI_API_BASE}")
    print()

    try:
        while True:
            time.sleep(5)
            # Print CSV row counts every 60s
            for csv_name in ["logon.csv", "device.csv", "file.csv", "http.csv"]:
                f = LOG_DIR / csv_name
                if f.exists():
                    with open(f, 'r', encoding='utf-8') as fh:
                        count = sum(1 for _ in fh) - 1  # subtract header
                    print(f"  📊 {csv_name}: {count} rows collected")
    except KeyboardInterrupt:
        print("\nCtrl+C pressed. Stopping all collectors...")
        for t in threads:
            t.join()
        print("All collectors stopped.")
        print("Logs saved to:", LOG_DIR.absolute())
    if __name__ == "__main__":

     import argparse
    parser = argparse.ArgumentParser(description="BTI Real-Time Windows Telemetry Collector")
    parser.add_argument("--user", "-u", default=None, help="Employee username / ID (e.g. abdul_moueed)")
    parser.add_argument("--pc", "-p", default=None, help="Workstation / Device Name (e.g. PC-1)")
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
        BTI_API_BASE = raw

    main()
