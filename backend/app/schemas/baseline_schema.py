from pydantic import BaseModel
from typing import Optional, Dict
from datetime import datetime

class BaselineResponse(BaseModel):
    user_id: str
    department: Optional[str] = None
    history_days: int
    baseline_dimensions: Dict[str, dict]
    updated_at: datetime

    class Config:
        orm_mode = True

class DeviationResponse(BaseModel):
    signal_b: float
    z_scores: Dict[str, float]
    cold_start: bool

class ResetRequest(BaseModel):
    reason: str

class ResetResponse(BaseModel):
    status: str
    user_id: str
    reset_at: datetime
