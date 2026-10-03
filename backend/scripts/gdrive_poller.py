"""
gdrive_poller.py
Polls Google Drive Activity API and ships events to BTI backend.
Run once manually or schedule with Task Scheduler.

Usage:
    python gdrive_poller.py

First run opens browser for Google OAuth consent.
Token saved to token.json for future runs (no re-auth needed).
"""
import json
import os
import sys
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
SCOPES = [
    "https://www.googleapis.com/auth/drive.activity.readonly",
    "https://www.googleapis.com/auth/drive.readonly",
]

# Path to downloaded credentials JSON
CREDENTIALS_FILE = os.path.join(
    os.path.dirname(__file__),
    "gdrive_credentials.json"
)
TOKEN_FILE = os.path.join(os.path.dirname(__file__), "gdrive_token.json")

BTI_API = os.getenv("BTI_API_URL", "http://localhost:8000/api/v1")

# Poll last N minutes of activity
LOOKBACK_MINUTES = int(os.getenv("GDRIVE_LOOKBACK_MINUTES", "60"))

# ── Action type mapping ───────────────────────────────────────────────────────
_ACTION_MAP = {
    "create":   "CREATE",
    "edit":     "EDIT",
    "move":     "MOVE",
    "rename":   "RENAME",
    "delete":   "DELETE",
    "restore":  "RESTORE",
    "permissionChange": "SHARE",
    "comment":  "COMMENT",
    "dlpChange": "DLP_CHANGE",
    "reference": "VIEW",
    "settingsChange": "SETTINGS",
}

_MIME_RISK = {
    "application/vnd.google-apps.spreadsheet": "TIER1",
    "application/vnd.google-apps.document":    "TIER2",
    "application/pdf":                         "TIER1",
    "application/zip":                         "TIER1",
}


def get_credentials():
    creds = None
    if os.path.exists(TOKEN_FILE):
        creds = Credentials.from_authorized_user_file(TOKEN_FILE, SCOPES)
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(GRequest())
        else:
            if not os.path.exists(CREDENTIALS_FILE):
                print(f"\n❌  credentials file not found at: {CREDENTIALS_FILE}")
                print("   Copy your downloaded JSON there and retry.")
                sys.exit(1)
            flow = InstalledAppFlow.from_client_secrets_file(CREDENTIALS_FILE, SCOPES)
            creds = flow.run_local_server(port=0)
        with open(TOKEN_FILE, "w") as f:
            f.write(creds.to_json())
    return creds


def ship_event(user_id: str, action: str, file_name: str, mime_type: str,
               file_id: str, shared_externally: bool, shared_with: list,
               file_size: int = 0):
    payload = {
        "user_id":          user_id,
        "action":           action,
        "file_name":        file_name,
        "file_id":          file_id,
        "mime_type":        mime_type,
        "shared_externally": shared_externally,
        "shared_with":      shared_with,
        "file_size_bytes":  file_size,
        "user_email":       user_id,
    }
    try:
        r = requests.post(f"{BTI_API}/connectors/gdrive/activity", json=payload, timeout=8)
        if r.status_code == 202:
            print(f"  ✅  [{action}] {file_name} → event_id={r.json().get('event_id')}")
        else:
            print(f"  ⚠️  [{action}] {file_name} → HTTP {r.status_code}")
    except Exception as e:
        print(f"  ❌  [{action}] {file_name} → {e}")


def poll_drive_activity():
    creds = get_credentials()
    activity_service = build("driveactivity", "v2", credentials=creds)
    drive_service    = build("drive", "v3", credentials=creds)

    # Get authenticated user email
    about = drive_service.about().get(fields="user").execute()
    user_email = about.get("user", {}).get("emailAddress", "unknown")
    user_id = user_email.split("@")[0]
    print(f"\n🔍  Polling Drive activity for: {user_email}")

    # Time filter
    since = (datetime.now(timezone.utc) - timedelta(minutes=LOOKBACK_MINUTES)).strftime(
        "%Y-%m-%dT%H:%M:%S.000Z"
    )

    body = {
        "pageSize": 50,
        "filter": f"time >= \"{since}\"",
    }

    total = 0
    page_token = None

    while True:
        if page_token:
            body["pageToken"] = page_token

        response = activity_service.activity().query(body=body).execute()
        activities = response.get("activities", [])

        for act in activities:
            # Extract action
            actions = act.get("primaryActionDetail", {})
            action_key = next(iter(actions), "reference")
            action = _ACTION_MAP.get(action_key, action_key.upper())

            # Extract targets (files)
            targets = act.get("targets", [])
            for target in targets:
                drive_item = target.get("driveItem", {})
                file_name = drive_item.get("name", "unknown")
                file_id   = drive_item.get("name", "").split("/")[-1]
                mime_type = drive_item.get("mimeType", "")

                # Extract actors (who did it)
                actors = act.get("actors", [])
                for actor in actors:
                    actor_user = actor.get("user", {})
                    known_user = actor_user.get("knownUser", {})
                    actor_email = known_user.get("personName", user_email)
                    actor_id = actor_email.split("@")[0] if "@" in actor_email else user_id

                # Check for external sharing
                shared_externally = False
                shared_with = []
                if action == "SHARE":
                    perm_changes = actions.get("permissionChange", {})
                    added_perms = perm_changes.get("addedPermissions", [])
                    for perm in added_perms:
                        grantee = perm.get("group", perm.get("anyone", perm.get("user", {})))
                        email = grantee.get("email", "")
                        if email and user_email.split("@")[1] not in email:
                            shared_externally = True
                            shared_with.append(email)

                asset_tier = _MIME_RISK.get(mime_type, "TIER2")
                if shared_externally:
                    asset_tier = "TIER1"

                ship_event(
                    user_id=user_id,
                    action=action,
                    file_name=file_name,
                    mime_type=mime_type,
                    file_id=file_id,
                    shared_externally=shared_externally,
                    shared_with=shared_with,
                )
                total += 1

        page_token = response.get("nextPageToken")
        if not page_token:
            break

    print(f"\n✅  Done — shipped {total} Drive activity events to BTI backend.")


if __name__ == "__main__":
    poll_drive_activity()
