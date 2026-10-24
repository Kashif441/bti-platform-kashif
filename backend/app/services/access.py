"""
services/access.py
Small, shared access rules used by several routers.
"""
import logging
from typing import Iterable, Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.user import User

logger = logging.getLogger("bti.access")

STAFF_ROLES = ("admin", "it_head", "manager", "team_lead", "analyst")
MANAGER_ROLES = ("admin", "it_head", "manager")


def require_roles(user: User, roles: Iterable[str]) -> None:
    if user.role.value not in roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have access to this resource.")


def user_identities(user: User) -> list:
    """Every id a monitored user's events may be stored under (id, email, email local part)."""
    email = user.email or ""
    local = email.split("@")[0]
    ids = {str(user.id), email, email.lower(), local, local.lower(), local.replace(".", "_"), local.lower().replace(".", "_")}
    return [i for i in ids if i]


def require_activity_viewer(user: User, subject_user_id: str) -> None:
    """Staff may view anyone's activity; employees only their own."""
    if user.role.value in STAFF_ROLES:
        return
    if str(subject_user_id).lower() not in {i.lower() for i in user_identities(user)}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only view your own activity.")


def agent_identity(db: Session, token: Optional[str]) -> Optional[str]:
    """Owner of a valid agent token; 401 for an invalid one; None (logged) when no token is sent."""
    if not token:
        logger.warning("[AGENT] Request without an agent token accepted (legacy mode)")
        return None
    from app.api.v1.endpoints.agent import validate_agent_token
    owner = validate_agent_token(token, db)
    if not owner:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired agent token")
    return owner
