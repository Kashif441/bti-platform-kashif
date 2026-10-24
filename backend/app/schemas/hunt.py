"""
app/schemas/hunt.py
Schemas for M5.1 NLP Threat Hunting API.
"""
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field


class ThreatHuntRequest(BaseModel):
    query: str = Field(..., description="Natural language hunting question", example="file copies by leo_mason after hours")
    limit: Optional[int] = Field(100, ge=1, le=200)


class ThreatHuntTimelineItem(BaseModel):
    id:          int
    user_id:     str
    timestamp:   Optional[str] = None
    event_type:  str
    action:      str
    resource:    Optional[str] = None
    destination: Optional[str] = None
    bytes:       Optional[int] = None
    risk_score:  Optional[float] = None
    risk_band:   Optional[str] = None
    user_score:  Optional[int] = None
    user_band:   Optional[str] = None
    source:      str
    link:        Optional[str] = None
    detail:      Optional[Dict[str, Any]] = None


class HuntUserSummary(BaseModel):
    user_id:   str
    hits:      int
    score:     Optional[int] = None
    risk_band: Optional[str] = None


class ThreatHuntResponse(BaseModel):
    query:                str
    matched_events_count: int
    counts:               Dict[str, int] = {}
    extracted_criteria:   Dict[str, Any]
    generated_sql_filter: str
    timeline:             List[ThreatHuntTimelineItem]
    user_summary:         List[HuntUserSummary] = []
    latest_event_at:      Optional[str] = None
    note:                 Optional[str] = None
