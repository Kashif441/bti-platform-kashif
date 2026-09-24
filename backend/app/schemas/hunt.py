"""
app/schemas/hunt.py
Schemas for M5.1 NLP Threat Hunting API.
"""
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field


class ThreatHuntRequest(BaseModel):
    query: str = Field(..., description="Natural language hunting question", example="show users who accessed payroll after midnight")
    limit: Optional[int] = Field(50, ge=1, le=200)


class ThreatHuntTimelineItem(BaseModel):
    id:           int
    event_id:     Optional[str] = None
    user_id:      str
    timestamp:    Optional[str] = None
    event_type:   str
    action:       str
    resource:     Optional[str] = None
    destination:  Optional[str] = None
    bytes:        Optional[int] = None
    risk_score:   Optional[float] = None
    risk_band:    Optional[str] = None
    source:       Optional[str] = None
    detail:       Optional[Dict[str, Any]] = None


class ThreatHuntResponse(BaseModel):
    query:                str
    matched_events_count: int
    extracted_criteria:   Dict[str, Any]
    generated_sql_filter: str
    timeline:             List[ThreatHuntTimelineItem]
