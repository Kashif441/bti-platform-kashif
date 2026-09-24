"""
app/api/v1/endpoints/assets.py
M1.1 Critical Crown Jewel Asset Registry — DB-backed CRUD.
"""
import logging
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.asset import AssetRegistry

logger = logging.getLogger(__name__)
router = APIRouter(tags=["M1.1 - Assets"])

# Default assets loaded on first request if table is empty
_DEFAULT_ASSETS = [
    {"name": "Campus Payroll & Salary Database",  "asset_type": "PostgreSQL Database",    "tier": 1, "d_score": 1.00},
    {"name": "Active Directory Identity Server",  "asset_type": "Domain Controller",       "tier": 1, "d_score": 1.00},
    {"name": "Faculty Grade Submission Portal",   "asset_type": "Web Application / API",  "tier": 2, "d_score": 0.75},
    {"name": "Student Academic Records Store",    "asset_type": "File Share (NFS/SMB)",   "tier": 2, "d_score": 0.75},
    {"name": "Campus Library Catalog Server",     "asset_type": "Search Service",          "tier": 4, "d_score": 0.25},
]


def _seed_defaults(db: Session):
    """Populate asset_registry with defaults on first call."""
    if db.query(AssetRegistry).count() == 0:
        for a in _DEFAULT_ASSETS:
            db.add(AssetRegistry(**a))
        db.commit()


class AssetIn(BaseModel):
    name: str
    asset_type: str
    tier: int = 3
    d_score: float = 0.50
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


@router.get("", status_code=200, response_model=list[AssetOut])
@router.get("/", status_code=200, response_model=list[AssetOut])
def list_assets(db: Session = Depends(get_db)):
    _seed_defaults(db)
    return db.query(AssetRegistry).order_by(AssetRegistry.tier, AssetRegistry.id).all()


@router.get("/{asset_id}", status_code=200, response_model=AssetOut)
def get_asset(asset_id: int, db: Session = Depends(get_db)):
    _seed_defaults(db)
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    return asset


@router.post("", status_code=201, response_model=AssetOut)
@router.post("/", status_code=201, response_model=AssetOut)
def create_asset(data: AssetIn, db: Session = Depends(get_db)):
    asset = AssetRegistry(**data.model_dump())
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


@router.put("/{asset_id}", status_code=200, response_model=AssetOut)
def update_asset(asset_id: int, data: AssetIn, db: Session = Depends(get_db)):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(asset, field, value)
    db.commit()
    db.refresh(asset)
    return asset


@router.post("/simulate", status_code=200)
def simulate_asset_events(data: dict, db: Session = Depends(get_db)):
    """
    POST /assets/simulate — generate synthetic behavioral events for a given asset tier.
    Used for demo/testing: pumps events through the ML pipeline.
    """
    import random
    from app.core.rabbitmq import publish_event

    asset_id  = data.get("asset_id")
    user_id   = data.get("user_id", "sim_user_001")
    count     = min(int(data.get("count", 5)), 50)
    tier      = "TIER1"

    if asset_id:
        asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
        if asset:
            tier = f"TIER{asset.tier}"

    generated = []
    for i in range(count):
        features = {
            "file_copy_count":    random.randint(0, 150),
            "http_upload_bytes":  random.randint(0, 10_000_000),
            "off_hours_login":    random.randint(0, 1),
            "usb_event_count":    random.randint(0, 5),
            "email_recipients":   random.randint(0, 20),
            "login_count":        random.randint(1, 10),
            "after_hours_logins": random.randint(0, 3),
        }
        publish_event({
            "user_id":    user_id,
            "features":   features,
            "event_type": "simulated_asset_access",
            "asset_tier": tier,
            "context_indicators": {"is_after_hours_access": bool(features["off_hours_login"])},
        })
        generated.append({"event": i + 1, "features": features})

    return {"status": "simulated", "count": count, "user_id": user_id, "asset_tier": tier, "events": generated}


@router.post("/register", status_code=201, response_model=AssetOut)
def register_asset(data: AssetIn, db: Session = Depends(get_db)):
    """Alias for POST / — spec uses /register path."""
    asset = AssetRegistry(**data.model_dump())
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


@router.delete("/{asset_id}", status_code=204)
def delete_asset(asset_id: int, db: Session = Depends(get_db)):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")
    db.delete(asset)
    db.commit()
