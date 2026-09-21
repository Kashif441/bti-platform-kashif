"""
backend/app/api/v1/endpoints/users.py
User account controls — Suspend and Reinstate with Audit Logging.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel
from datetime import datetime
from typing import Optional

from app.core.database import get_db
from app.models.user import User
from app.models.audit import AuditLog

router = APIRouter(prefix="/users", tags=["Users"])


class SuspendRequest(BaseModel):
    reason: str


class SuspendResponse(BaseModel):
    user_id: int
    is_suspended: bool
    suspended_at: Optional[datetime] = None
    reason: str


@router.put("/{user_id}/suspend", response_model=SuspendResponse)
def suspend_user(
    user_id: int,
    req: SuspendRequest,
    db: Session = Depends(get_db)
):
    """
    Suspends a high-risk user account.
    Prevents further authentications and logs action to audit_log.
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User {user_id} not found"
        )

    user.is_suspended = True
    user.suspended_at = datetime.utcnow()

    audit_entry = AuditLog(
        user_id=user_id,
        action="USER_SUSPENDED",
        entity_type="USER",
        entity_id=user_id,
        details={"reason": req.reason}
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
    db: Session = Depends(get_db)
):
    """
    Reinstates a suspended user account upon investigation closure.
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User {user_id} not found"
        )

    user.is_suspended = False
    user.suspended_at = None

    audit_entry = AuditLog(
        user_id=user_id,
        action="USER_REINSTATED",
        entity_type="USER",
        entity_id=user_id,
        details={"reason": req.reason}
    )
    db.add(audit_entry)
    db.commit()

    return SuspendResponse(
        user_id=user.id,
        is_suspended=user.is_suspended,
        suspended_at=None,
        reason=req.reason
    )
