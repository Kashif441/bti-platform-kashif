from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel
from datetime import datetime
from typing import Optional, List
from passlib.context import CryptContext

from app.core.database import get_db
from app.models.user import User, UserRole
from app.models.audit import AuditLog
from app.api.v1.endpoints.auth import get_current_user

router = APIRouter(tags=["Users"])

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


class UserOut(BaseModel):
    id: int
    full_name: str
    email: str
    role: str
    is_suspended: bool
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class UserCreate(BaseModel):
    full_name: str
    email: str
    password: str
    role: str = "analyst"


class SuspendRequest(BaseModel):
    reason: str


class SuspendResponse(BaseModel):
    user_id: int
    is_suspended: bool
    suspended_at: Optional[datetime] = None
    reason: str


@router.get("/", response_model=List[UserOut])
def list_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return db.query(User).order_by(User.created_at.desc()).all()


@router.post("/", response_model=UserOut, status_code=201)
def create_user(
    req: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role.value not in ("admin",):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    existing = db.query(User).filter(User.email == req.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    try:
        role = UserRole(req.role)
    except ValueError:
        role = UserRole.analyst
    user = User(
        full_name=req.full_name,
        email=req.email,
        hashed_password=pwd_context.hash(req.password),
        role=role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.put("/{user_id}/suspend", response_model=SuspendResponse)
def suspend_user(
    user_id: int,
    req: SuspendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role.value not in ("admin", "hod", "manager"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions to suspend users")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User {user_id} not found"
        )

    user.is_suspended = True
    user.suspended_at = datetime.utcnow()

    audit_entry = AuditLog(
        actor=str(current_user.id),
        action="USER_SUSPENDED",
        entity_type="USER",
        entity_id=str(user_id),
        detail={"reason": req.reason}
    )
    db.add(audit_entry)
    db.commit()

    return SuspendResponse(
        user_id=user.id,
        is_suspended=user.is_suspended,
        suspended_at=user.suspended_at,
        reason=req.reason
    )


@router.put("/{user_id}/reinstate", response_model=SuspendResponse)
def reinstate_user(
    user_id: int,
    req: SuspendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role.value not in ("admin", "hod", "manager"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions to reinstate users")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User {user_id} not found"
        )

    user.is_suspended = False
    user.suspended_at = None

    audit_entry = AuditLog(
        actor=str(current_user.id),
        action="USER_REINSTATED",
        entity_type="USER",
        entity_id=str(user_id),
        detail={"reason": req.reason}
    )
    db.add(audit_entry)
    db.commit()

    return SuspendResponse(
        user_id=user.id,
        is_suspended=user.is_suspended,
        suspended_at=None,
        reason=req.reason
    )
