from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime

class AssetCreate(BaseModel):
    resource_identifier: str = Field(..., max_length=500)
    resource_type: str = Field(..., max_length=50) # 'file', 'db', 'repo', 'drive_folder'
    sensitivity_tier: int = Field(..., ge=1, le=4)

class AssetUpdate(BaseModel):
    resource_type: Optional[str] = Field(None, max_length=50)
    sensitivity_tier: Optional[int] = Field(None, ge=1, le=4)

class AssetResponse(BaseModel):
    id: int
    resource_identifier: str
    resource_type: str
    sensitivity_tier: int
    d_score: float
    created_at: datetime
    created_by: Optional[int] = None

    class Config:
        orm_mode = True
