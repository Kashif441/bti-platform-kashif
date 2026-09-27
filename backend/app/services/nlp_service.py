"""
app/services/nlp_service.py
M5.1 Natural Language Threat Hunting Query Engine using spaCy.
Translates human questions into SQL filters over normalized_events.
"""
import re
try:
    import spacy
except ImportError:
    spacy = None

import logging
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

# Load spaCy NLP model
try:
    nlp = spacy.load("en_core_web_sm")
    logger.info("✅ spaCy en_core_web_sm loaded for Threat Hunting.")
except Exception as e:
    logger.warning(f"⚠️ spaCy model load failed, falling back to regex: {e}")
    nlp = None

# Threat hunting keyword mapping
KEYWORD_FILTERS = {
    "usb": "action_type ILIKE '%usb%' OR resource_accessed ILIKE '%usb%'",
    "removable": "action_type ILIKE '%usb%' OR action_type ILIKE '%removable%'",
    "payroll": "resource_accessed ILIKE '%payroll%' OR destination_ip ILIKE '%payroll%'",
    "database": "resource_accessed ILIKE '%db%' OR resource_accessed ILIKE '%database%'",
    "vpn": "event_type = 'vpn' OR action_type ILIKE '%vpn%'",
    "login": "action_type ILIKE '%login%' OR action_type ILIKE '%logon%'",
    "download": "action_type ILIKE '%download%' OR bytes_transferred > 5000000",
    "exfil": "action_type ILIKE '%share%' OR bytes_transferred > 10000000",
    "print": "action_type ILIKE '%print%'",
}


def parse_natural_language_query(query: str) -> Dict[str, Any]:
    """
    Extracts structured hunting criteria:
      - user_id / target username
      - time windows (after midnight, last week, weekend)
      - resource / action keywords
    """
    query_lower = query.lower()
    filters = []
    extracted_entities = {
        "keywords": [],
        "user_id": None,
        "time_filter": None,
        "hour_filter": None
    }

    # 1. User identification (e.g. "user U123", "Zara", "user_45")
    user_match = re.search(r'\b(?:user|usr|emp)[\s_-]+([a-zA-Z0-9_]+)\b', query_lower)
    if user_match:
        candidate = user_match.group(1).upper()
        if candidate not in ("S", "ID", "NAME", "ALL", "WHO", "THAT"):
            extracted_entities["user_id"] = candidate
            filters.append(f"user_id = '{extracted_entities['user_id']}'")

    # 2. Time-of-day filters (e.g. "after hours", "midnight", "2 am")
    if "midnight" in query_lower or "after midnight" in query_lower:
        extracted_entities["hour_filter"] = "00:00 - 05:00"
        filters.append("EXTRACT(HOUR FROM timestamp) >= 0 AND EXTRACT(HOUR FROM timestamp) < 6")
    elif "after hours" in query_lower or "off hours" in query_lower:
        extracted_entities["hour_filter"] = "Outside 09:00 - 18:00"
        filters.append("(EXTRACT(HOUR FROM timestamp) < 9 OR EXTRACT(HOUR FROM timestamp) >= 18)")

    # 3. Relative date filters (e.g. "last week", "yesterday", "last 24 hours")
    if "last week" in query_lower:
        extracted_entities["time_filter"] = "Last 7 days"
        filters.append("timestamp >= NOW() - INTERVAL '7 days'")
    elif "yesterday" in query_lower:
        extracted_entities["time_filter"] = "Yesterday"
        filters.append("timestamp >= NOW() - INTERVAL '2 days'")
    elif "today" in query_lower or "24 hours" in query_lower:
        extracted_entities["time_filter"] = "Last 24 hours"
        filters.append("timestamp >= NOW() - INTERVAL '24 hours'")

    # 4. Resource & action keywords
    for word, sql_clause in KEYWORD_FILTERS.items():
        if word in query_lower:
            extracted_entities["keywords"].append(word)
            filters.append(f"({sql_clause})")

    where_clause = " AND ".join(filters) if filters else "1=1"
    return {
        "where_clause": where_clause,
        "extracted_entities": extracted_entities
    }


def execute_threat_hunt(db: Session, query: str, limit: int = 50) -> Dict[str, Any]:
    """
    Parses NL query, constructs parameterized SQL, queries normalized_events,
    and returns a structured timeline.
    """
    parsed = parse_natural_language_query(query)
    where_clause = parsed["where_clause"]

    sql = f"""
        SELECT id, event_id, user_id, timestamp, event_type, action_type,
               resource_accessed, destination_ip, bytes_transferred
        FROM normalized_events
        WHERE {where_clause}
        ORDER BY timestamp DESC
        LIMIT :limit
    """

    try:
        rows = db.execute(text(sql), {"limit": limit}).fetchall()
        timeline = [
            {
                "id": r[0],
                "event_id": r[1],
                "user_id": r[2],
                "timestamp": r[3].isoformat() if r[3] else None,
                "event_type": r[4],
                "action": r[5],
                "resource": r[6],
                "destination": r[7],
                "bytes": r[8],
            }
            for r in rows
        ]
        return {
            "query": query,
            "matched_events_count": len(timeline),
            "extracted_criteria": parsed["extracted_entities"],
            "generated_sql_filter": where_clause,
            "timeline": timeline
        }
    except Exception as e:
        logger.error(f"Threat hunt SQL execution failed: {e}")
        return {
            "query": query,
            "matched_events_count": 0,
            "extracted_criteria": parsed["extracted_entities"],
            "generated_sql_filter": where_clause,
            "timeline": [],
            "error": str(e)
        }