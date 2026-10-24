import secrets
import logging
from datetime import datetime, timedelta
from typing import Optional, List

from app.core.config import settings

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator

_EMAIL_PATTERN = r'^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z0-9]{2,}$'
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.audit import AuditLog
from app.services.audit_service import write_audit as _write_audit
from app.api.v1.endpoints.auth import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Users"])


class UserOut(BaseModel):
    id: int
    full_name: str
    email: str
    role: str
    is_suspended: bool
    account_status: str
    department: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


_VALID_ROLES = {"analyst", "team_lead", "manager", "it_head", "admin", "employee"}
_ROLE_RANK = {"employee": 0, "analyst": 1, "team_lead": 2, "manager": 3, "it_head": 4, "admin": 5}


def _rank(user: User) -> int:
    return _ROLE_RANK.get(user.role.value, 0)


def _require_can_manage(actor: User, target: User, verb: str) -> None:
    """Nobody acts on themselves; non-admins only act on accounts ranked below them."""
    if actor.id == target.id:
        raise HTTPException(status_code=403, detail=f"You cannot {verb} your own account.")
    if actor.role != UserRole.admin and _rank(target) >= _rank(actor):
        raise HTTPException(status_code=403, detail=f"You cannot {verb} an account with a role equal to or above yours.")


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=5, max_length=254, pattern=_EMAIL_PATTERN)
    role: str = Field(default="analyst", max_length=32)
    department_id: Optional[int] = Field(default=None, gt=0)

    @field_validator("role")
    @classmethod
    def validate_role(cls, v: str) -> str:
        if v not in _VALID_ROLES:
            raise ValueError(f"Invalid role. Must be one of: {', '.join(sorted(_VALID_ROLES))}")
        return v


class SuspendRequest(BaseModel):
    reason: str = Field(min_length=10, max_length=500)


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
    if current_user.role not in (UserRole.admin, UserRole.it_head, UserRole.manager):
        raise HTTPException(status_code=403, detail="Access to the user directory is restricted.")
    from app.models.user import Department
    depts = {d.id: d.name for d in db.query(Department).all()}
    users = db.query(User).order_by(User.created_at.desc()).all()
    return [
        UserOut(
            id=u.id,
            full_name=u.full_name,
            email=u.email,
            role=u.role.value,
            is_suspended=u.is_suspended,
            account_status=u.account_status.value if u.account_status else "active",
            department=depts.get(u.department_id),
            created_at=u.created_at,
        )
        for u in users
    ]


@router.get("/pending-approval", response_model=List[UserOut])
def list_pending_approval(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Admin-only: list accounts waiting for approval."""
    if current_user.role != UserRole.admin:
        raise HTTPException(status_code=403, detail="Admin access required.")
    users = db.query(User).filter(
        User.account_status == AccountStatus.pending_approval
    ).order_by(User.created_at.desc()).all()
    return [
        UserOut(
            id=u.id, full_name=u.full_name, email=u.email, role=u.role.value,
            is_suspended=u.is_suspended,
            account_status=u.account_status.value,
            created_at=u.created_at,
        )
        for u in users
    ]


@router.get("/pending-reactivation", response_model=List[UserOut])
def list_pending_reactivation(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """IT Head + Admin: list suspended/suspicious accounts for review or manual reactivation."""
    if current_user.role not in (UserRole.it_head, UserRole.admin):
        raise HTTPException(status_code=403, detail="IT Head or Admin access required.")
    users = db.query(User).filter(
        User.account_status.in_([AccountStatus.suspended, AccountStatus.suspicious, AccountStatus.under_review])
    ).order_by(User.created_at.desc()).all()
    return [
        UserOut(
            id=u.id, full_name=u.full_name, email=u.email, role=u.role.value,
            is_suspended=u.is_suspended,
            account_status=u.account_status.value,
            created_at=u.created_at,
        )
        for u in users
    ]


@router.get("/pending-suspension")
def list_pending_suspension(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """IT Head + Admin: list users with open HIGH/CRITICAL incidents + time remaining before auto-suspend."""
    if current_user.role not in (UserRole.it_head, UserRole.admin):
        raise HTTPException(status_code=403, detail="IT Head or Admin access required.")

    from app.models.incident import IncidentCase
    from datetime import timezone

    alert_window = settings.AUTO_SUSPEND_ALERT_MINUTES
    sla_window = settings.AUTO_SUSPEND_MINUTES
    now = datetime.utcnow()
    cutoff = now - timedelta(minutes=sla_window)

    incidents = (
        db.query(IncidentCase)
        .filter(
            IncidentCase.severity.in_(["HIGH", "CRITICAL"]),
            IncidentCase.status == "open",
            IncidentCase.created_at >= cutoff,
        )
        .order_by(IncidentCase.created_at.asc())
        .all()
    )

    result = []
    seen_users = set()
    for inc in incidents:
        user = _resolve_user(db, inc.user_id)
        if not user or user.account_status != AccountStatus.active:
            continue
        if user.id in seen_users:
            continue
        seen_users.add(user.id)

        created = inc.created_at
        if created.tzinfo is not None:
            created = created.replace(tzinfo=None)
        elapsed = (now - created).total_seconds() / 60
        remaining = max(0, sla_window - elapsed)
        auto_suspend_in = max(0, remaining)
        notify_passed = elapsed >= alert_window

        result.append({
            "user_id":        user.id,
            "full_name":      user.full_name,
            "email":          user.email,
            "incident_id":    inc.id,
            "case_number":    getattr(inc, "case_number", str(inc.id)),
            "severity":       inc.severity,
            "incident_age_minutes": round(elapsed, 1),
            "auto_suspend_in_minutes": round(auto_suspend_in, 1),
            "notify_sent":    notify_passed,
        })

    return result


def _resolve_user(db, user_id_str) -> Optional[User]:
    try:
        return db.query(User).filter(User.id == int(user_id_str)).first()
    except (ValueError, TypeError):
        return db.query(User).filter(User.email == user_id_str).first()


@router.post("/", response_model=UserOut, status_code=201)
def create_user(
    req: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.it_head, UserRole.admin):
        raise HTTPException(status_code=403, detail="IT Head or Admin access required.")

    existing = db.query(User).filter(User.email == req.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered.")

    role = UserRole(req.role)
    if current_user.role != UserRole.admin and _ROLE_RANK[req.role] >= _rank(current_user):
        raise HTTPException(status_code=403, detail="You can only create accounts with a role below your own.")

    token = secrets.token_urlsafe(32)
    expiry = datetime.utcnow() + timedelta(hours=24)

    user = User(
        full_name=req.full_name,
        email=req.email,
        hashed_password=None,
        role=role,
        department_id=req.department_id,
        account_status=AccountStatus.pending_invite,
        invite_token=token,
        invite_token_expiry=expiry,
    )
    db.add(user)
    db.flush()

    db.commit()
    db.refresh(user)
    _write_audit(db, actor=current_user.email, action="USER_INVITE_SENT",
                 entity_type="USER", entity_id=user.id,
                 detail={"email": req.email, "role": req.role, "invited_by": current_user.email})

    from app.services.email_service import send_invite_email
    send_invite_email(user.email, user.full_name, token)
    logger.info("Invite sent to %s by %s", user.email, current_user.email)

    return UserOut(
        id=user.id, full_name=user.full_name, email=user.email,
        role=user.role.value, is_suspended=user.is_suspended,
        account_status=user.account_status.value, created_at=user.created_at,
    )


@router.put("/{user_id}/suspend", response_model=SuspendResponse)
def suspend_user(
    user_id: int,
    req: SuspendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.admin, UserRole.it_head, UserRole.manager):
        raise HTTPException(status_code=403, detail="Insufficient permissions to suspend users.")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail=f"User {user_id} not found.")
    _require_can_manage(current_user, user, "suspend")

    before = user.account_status.value if user.account_status else "active"
    user.is_suspended = True
    user.suspended_at = datetime.utcnow()
    user.account_status = AccountStatus.suspended

    _write_audit(db, actor=current_user.email, action="USER_SUSPENDED",
                 entity_type="USER", entity_id=user_id, detail={"reason": req.reason, "target": user.email},
                 before={"account_status": before}, after={"account_status": "suspended"})
    return SuspendResponse(user_id=user.id, is_suspended=True,
                           suspended_at=user.suspended_at, reason=req.reason)


@router.put("/{user_id}/reinstate", response_model=SuspendResponse)
def reinstate_user(
    user_id: int,
    req: SuspendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.admin, UserRole.it_head, UserRole.manager):
        raise HTTPException(status_code=403, detail="Insufficient permissions to reinstate users.")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail=f"User {user_id} not found.")
    _require_can_manage(current_user, user, "reinstate")

    before = user.account_status.value if user.account_status else "suspended"
    user.is_suspended = False
    user.suspended_at = None
    user.account_status = AccountStatus.active

    _write_audit(db, actor=current_user.email, action="USER_REINSTATED",
                 entity_type="USER", entity_id=user_id, detail={"reason": req.reason, "target": user.email},
                 before={"account_status": before}, after={"account_status": "active"})
    return SuspendResponse(user_id=user.id, is_suspended=False, suspended_at=None, reason=req.reason)
