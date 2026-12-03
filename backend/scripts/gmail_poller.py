"""
gmail_poller.py
Polls Gmail SENT folder and ships email behavioral features to BTI backend.

Features populated:
  emails_sent          - total emails sent today
  emails_after_hours   - emails sent before 08:00 or after 18:00
  avg_attachments      - average attachments per sent email today

Usage:
    python gmail_poller.py              # run once
    python gmail_poller.py --loop       # run every 5 minutes

First run opens browser for Google OAuth consent.
Token saved to gmail_token.json for future runs (no re-auth needed).
"""
import os
import sys
import json
import time

# Force UTF-8 output so emoji print statements work on Windows cp1252 terminals
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
import base64
import argparse
import requests
from datetime import datetime, timezone, timedelta

# ── Google API setup ──────────────────────────────────────────────────────────
try:
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from google.auth.transport.requests import Request as GRequest
    from googleapiclient.discovery import build
except ImportError:
    print("Installing Google API libraries...")
    os.system(f"{sys.executable} -m pip install google-auth google-auth-oauthlib google-auth-httplib2 google-api-python-client")
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from google.auth.transport.requests import Request as GRequest
    from googleapiclient.discovery import build

# ── Config ────────────────────────────────────────────────────────────────────
SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"]

SCRIPTS_DIR       = os.path.dirname(__file__)
PROJECT_ROOT      = os.path.abspath(os.path.join(SCRIPTS_DIR, "..", "..", ".."))

# Try scripts dir first, then project root (where you downloaded it)
CREDENTIALS_FILE  = (
    os.path.join(SCRIPTS_DIR, "gmail_credentials.json")
    if os.path.exists(os.path.join(SCRIPTS_DIR, "gmail_credentials.json"))
    else os.path.join(PROJECT_ROOT, next(
        (f for f in os.listdir(PROJECT_ROOT) if f.startswith("client_secret") and f.endswith(".json")),
        "client_secret.json"
    ))
)
TOKEN_FILE        = os.path.join(SCRIPTS_DIR, "gmail_token.json")
BTI_API           = os.getenv("BTI_API_URL", "http://localhost:8000/api/v1")
POLL_INTERVAL_SEC = int(os.getenv("GMAIL_POLL_INTERVAL", "60"))  # 1 minute

AFTER_HOURS_START = 18
AFTER_HOURS_END   = 8


def _after_hours(dt: datetime) -> bool:
    h = dt.hour
    return h < AFTER_HOURS_END or h >= AFTER_HOURS_START


def get_credentials():
    creds = None
    if os.path.exists(TOKEN_FILE):
        creds = Credentials.from_authorized_user_file(TOKEN_FILE, SCOPES)
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(GRequest())
        else:
            if not os.path.exists(CREDENTIALS_FILE):
                print(f"\n❌  Credentials file not found.")
                print(f"    Expected at: {CREDENTIALS_FILE}")
                print(f"    Download from: console.cloud.google.com → APIs & Services → Credentials")
                sys.exit(1)
            flow = InstalledAppFlow.from_client_secrets_file(CREDENTIALS_FILE, SCOPES)
            creds = flow.run_local_server(port=0)
        with open(TOKEN_FILE, "w") as f:
            f.write(creds.to_json())
    return creds


def count_attachments(msg_payload: dict) -> int:
    """Recursively count attachment parts in a message payload."""
    count = 0
    parts = msg_payload.get("parts", [])
    for part in parts:
        if part.get("filename") and part.get("body", {}).get("size", 0) > 0:
            count += 1
        count += count_attachments(part)
    return count


def poll_gmail():
    creds    = get_credentials()
    service  = build("gmail", "v1", credentials=creds)

    # Get authenticated user email
    profile    = service.users().getProfile(userId="me").execute()
    user_email = profile.get("emailAddress", "unknown")
    # Use BTI_USER_ID env var (set by Electron agent) so events match the logged-in user
    user_id    = os.getenv("BTI_USER_ID") or user_email.split("@")[0]
    print(f"\n📧  Polling Gmail SENT for: {user_email} (BTI user_id={user_id})")

    # Today's range in Gmail query format
    today_str = datetime.now(timezone.utc).strftime("%Y/%m/%d")
    query     = f"in:sent after:{today_str}"

    # Fetch sent message IDs for today
    messages  = []
    page_token = None
    while True:
        params = {"userId": "me", "q": query, "maxResults": 500}
        if page_token:
            params["pageToken"] = page_token
        result     = service.users().messages().list(**params).execute()
        messages  += result.get("messages", [])
        page_token = result.get("nextPageToken")
        if not page_token:
            break

    print(f"  Found {len(messages)} sent messages today")

    if not messages:
        _ship(user_id, 0, 0, 0.0)
        return

    emails_sent        = 0
    emails_after_hours = 0
    total_attachments  = 0

    for msg_ref in messages:
        try:
            msg = service.users().messages().get(
                userId="me",
                id=msg_ref["id"],
                format="metadata",
                metadataHeaders=["Date"]
            ).execute()

            # Parse send time from Date header
            headers   = {h["name"]: h["value"] for h in msg.get("payload", {}).get("headers", [])}
            date_str  = headers.get("Date", "")
            sent_time = None
            if date_str:
                from email.utils import parsedate_to_datetime
                try:
                    sent_time = parsedate_to_datetime(date_str)
                except Exception:
                    pass

            emails_sent += 1
            if sent_time and _after_hours(sent_time):
                emails_after_hours += 1

            # Count attachments - need full payload for this
            full_msg = service.users().messages().get(
                userId="me", id=msg_ref["id"], format="full"
            ).execute()
            total_attachments += count_attachments(full_msg.get("payload", {}))

        except Exception as e:
            print(f"  ⚠️  Could not parse message {msg_ref['id']}: {e}")
            emails_sent += 1  # still count it

    avg_att = round(total_attachments / emails_sent, 2) if emails_sent > 0 else 0.0
    print(f"  emails_sent={emails_sent}  after_hours={emails_after_hours}  avg_attachments={avg_att}")
    _ship(user_id, emails_sent, emails_after_hours, avg_att)


def _ship(user_id: str, emails_sent: int, emails_after_hours: int, avg_attachments: float):
    now       = datetime.now(timezone.utc)
    after_hrs = _after_hours(now)

    payload = {
        "user_id":    user_id,
        "event_type": "email_activity",
        "action":     "DAILY_EMAIL_AGGREGATE",
        "timestamp":  now.isoformat(),
        "asset_tier": "TIER2",
        "context_indicators": {
            "is_after_hours_access": after_hrs,
        },
        "features": {
            "emails_sent":         emails_sent,
            "emails_after_hours":  emails_after_hours,
            "avg_attachments":     avg_attachments,
            # Carrying forward login signal so pipeline has context
            "login_count":         1,
            "after_hours_logins":  int(after_hrs),
            "after_hrs_ratio":     1.0 if after_hrs else 0.0,
        },
        "metadata": {"source": "gmail_poller", "email": user_id},
    }

    try:
        r = requests.post(f"{BTI_API}/ingestion/events", json=payload, timeout=8)
        if r.status_code == 202:
            print(f"  ✅  Shipped to BTI - event_id={r.json().get('event_id')}")
        else:
            print(f"  ⚠️  BTI returned HTTP {r.status_code}: {r.text[:200]}")
    except Exception as e:
        print(f"  ❌  BTI dispatch failed: {e}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--loop", action="store_true", help="Poll every 5 minutes continuously")
    args = parser.parse_args()

    if args.loop:
        print(f"🔄  Gmail poller running (interval: {POLL_INTERVAL_SEC}s). Ctrl+C to stop.")
        while True:
            try:
                poll_gmail()
            except Exception as e:
                print(f"❌  Poll error: {e}")
            print(f"\n⏳  Next poll in {POLL_INTERVAL_SEC // 60} minutes...")
            time.sleep(POLL_INTERVAL_SEC)
    else:
        poll_gmail()
