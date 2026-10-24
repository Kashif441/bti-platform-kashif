"""
app/api/v1/endpoints/assets.py
M1.1 Critical Crown Jewel Asset Registry — DB-backed CRUD.
Signal D is derived from the tier on the server so it always matches the risk engine.
"""
import logging
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.asset import AssetRegistry
from app.models.user import User, UserRole
from app.api.v1.endpoints.auth import get_current_user
from app.services.risk_engine import asset_tier_to_signal_d

logger = logging.getLogger(__name__)
router = APIRouter(tags=["M1.1 - Assets"])

_ASSET_ROLES = (UserRole.admin, UserRole.it_head, UserRole.manager)


def _require_asset_role(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role not in _ASSET_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed to manage assets")
    return current_user


class AssetIn(BaseModel):
    name: str = Field(..., min_length=1)
    asset_type: str = Field(..., min_length=1)
    tier: int = Field(3, ge=1, le=4)
    owner: Optional[str] = None
    location: Optional[str] = None


class AssetOut(BaseModel):
    id: int
    name: str
    asset_type: str
    tier: int
    d_score: float
    owner: Optional[str] = None
    location: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


def _apply(asset: AssetRegistry, data: AssetIn) -> None:
    for field, value in data.model_dump().items():
        setattr(asset, field, value.strip() if isinstance(value, str) else value)
    asset.d_score = asset_tier_to_signal_d(f"TIER{data.tier}")


@router.get("", status_code=200, response_model=list[AssetOut])
def list_assets(db: Session = Depends(get_db), current_user: User = Depends(_require_asset_role)):
    return db.query(AssetRegistry).order_by(AssetRegistry.tier, AssetRegistry.id).all()


@router.get("/{asset_id}", status_code=200, response_model=AssetOut)
def get_asset(asset_id: int, db: Session = Depends(get_db), current_user: User = Depends(_require_asset_role)):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    return asset


@router.post("", status_code=201, response_model=AssetOut)
def create_asset(data: AssetIn, db: Session = Depends(get_db), current_user: User = Depends(_require_asset_role)):
    asset = AssetRegistry()
    _apply(asset, data)
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


@router.put("/{asset_id}", status_code=200, response_model=AssetOut)
def update_asset(asset_id: int, data: AssetIn, db: Session = Depends(get_db), current_user: User = Depends(_require_asset_role)):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    _apply(asset, data)
    db.commit()
    db.refresh(asset)
    return asset


@router.delete("/{asset_id}", status_code=204)
def delete_asset(asset_id: int, db: Session = Depends(get_db), current_user: User = Depends(_require_asset_role)):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    db.delete(asset)
    db.commit()
