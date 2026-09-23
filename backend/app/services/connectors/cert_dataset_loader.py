"""
app/services/connectors/cert_dataset_loader.py
CERT Insider Threat Dataset v4.2 loader.
Reads the CERT CSV, maps activity types, and yields NormalizedEvent-compatible dicts.
"""
import csv
import logging
from datetime import datetime
from typing import Dict, Any, Generator, List, Optional

logger = logging.getLogger("bti.connectors.cert")

ACTIVITY_MAP = {
    "logon":    "user_logon",
    "logoff":   "user_logoff",
    "email":    "email_activity",
    "file":     "file_access",
    "device":   "usb_device",
    "http":     "http_activity",
    "browsing": "http_activity",
    "copy":     "file_copy",
    "print":    "file_print",
}

DATE_FORMATS = ["%m/%d/%Y %H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"]


def _parse_ts(raw: str) -> Optional[datetime]:
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(raw.strip(), fmt)
        except ValueError:
            continue
    return None


class CERTDatasetLoader:
    """Streams CERT v4.2 CSV rows and converts them to normalised event dicts."""

    SOURCE = "cert_v4.2"

    def load_file(self, filepath: str, batch_size: int = 500) -> Generator[List[Dict[str, Any]], None, None]:
        """
        Yields batches of normalised event dicts from a CERT CSV file.
        Usage:
            loader = CERTDatasetLoader()
            for batch in loader.load_file("r2.csv"):
                for event in batch:
                    db.add(NormalizedEvent(**event))
        """
        batch = []
        with open(filepath, newline="", encoding="utf-8", errors="replace") as f:
            reader = csv.DictReader(f)
            for raw_row in reader:
                row = {k.lower().strip(): v for k, v in raw_row.items()}
                try:
                    norm = self.parse(row)
                    batch.append(norm)
                    if len(batch) >= batch_size:
                        yield batch
                        batch.clear()
                except Exception as e:
                    logger.debug(f"CERTLoader row error: {e}")
        if batch:
            yield batch

    def parse(self, row: Dict[str, str]) -> Dict[str, Any]:
        user_id    = row.get("user") or row.get("user_id") or "cert_unknown"
        activity   = (row.get("activity") or "unknown").lower().strip()
        event_type = ACTIVITY_MAP.get(activity, activity)
        resource   = row.get("to") or row.get("filename") or row.get("url") or row.get("details", "")
        dest_ip    = row.get("to_ip") or row.get("destination_ip") or row.get("ip")
        bytes_tx   = int(float(row.get("size", 0) or 0))
        ts_str     = row.get("date") or row.get("timestamp") or ""
        ts         = _parse_ts(ts_str)

        features = {
            "file_copy_count":   1 if "copy" in activity or "file" in activity else 0,
            "http_upload_bytes": bytes_tx if "http" in activity else 0,
            "off_hours_login":   1 if "after" in row.get("details", "").lower() else 0,
            "usb_event_count":   1 if "device" in activity or "usb" in activity else 0,
            "email_recipients":  1 if "email" in activity else 0,
        }

        return {
            "user_id":           user_id,
            "event_type":        event_type,
            "action_type":       activity.upper()[:50],
            "resource_accessed": str(resource)[:255] if resource else None,
            "destination_ip":    str(dest_ip)[:45] if dest_ip else None,
            "bytes_transferred": bytes_tx,
            "timestamp":         ts,
            "features":          features,
            "asset_tier":        "TIER3",
            "source":            self.SOURCE,
        }
