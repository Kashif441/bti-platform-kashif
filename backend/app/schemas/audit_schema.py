from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class AuditLogCreate(BaseModel):
    actor: str = Field(..., min_length=1, max_length=255, examples=["system:isolation_forest"])
    action: str = Field(..., min_length=1, max_length=100, examples=["flagged"])
    entity_type: str = Field(..., min_length=1, max_length=100, examples=["user"])
    entity_id: Optional[Any] = Field(None, description="int or string id of the entity", examples=[45])
    detail: Dict[str, Any] = Field(default_factory=dict, examples=[{"risk_score": 0.96}])


class AuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    actor: str
    action: str
    entity_type: str
    entity_id: Optional[str] = None
    detail: Optional[Dict[str, Any]] = None
    created_at: datetime


class AuditLogPage(BaseModel):
    items: List[AuditLogResponse]
    total: int
    page: int
    page_size: int
    pages: int
