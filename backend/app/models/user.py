from sqlalchemy import Column, Integer, String, Boolean, ForeignKey, Enum, DateTime
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import enum
from app.core.database import Base


class UserRole(str, enum.Enum):
    employee   = "employee"
    analyst    = "analyst"
    manager    = "manager"
    team_lead  = "team_lead"
    it_head    = "it_head"
    admin      = "admin"


class AccountStatus(str, enum.Enum):
    pending_invite   = "pending_invite"
    pending_approval = "pending_approval"
    active           = "active"
    suspended        = "suspended"
    under_review     = "under_review"
    suspicious       = "suspicious"


class Department(Base):
    __tablename__ = "departments"

    id   = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, nullable=False)

    users = relationship("User", back_populates="department")


class User(Base):
    __tablename__ = "users"

    id              = Column(Integer, primary_key=True, index=True)
    full_name       = Column(String, nullable=False)
    email           = Column(String, unique=True, nullable=False, index=True)
    hashed_password = Column(String, nullable=True)          # nullable until invite is accepted
    department_id   = Column(Integer, ForeignKey("departments.id"), nullable=True)
    role            = Column(Enum(UserRole), default=UserRole.analyst, nullable=False)

    # Account lifecycle
    account_status  = Column(
        Enum(AccountStatus, name="accountstatus"),
        default=AccountStatus.pending_invite,
        nullable=False,
    )
    is_suspended    = Column(Boolean, default=False, nullable=False)  # kept for backward compat
    suspended_at    = Column(DateTime, nullable=True)

    # Invite flow
    invite_token        = Column(String(128), nullable=True, index=True)
    invite_token_expiry = Column(DateTime, nullable=True)

    # TOTP (Google Authenticator)
    totp_secret      = Column(String(64), nullable=True)
    totp_enabled     = Column(Boolean, default=False, nullable=False)

    # Security questions (answers stored hashed)
    security_question_1   = Column(String(256), nullable=True)
    security_answer_hash_1 = Column(String(128), nullable=True)
    security_question_2   = Column(String(256), nullable=True)
    security_answer_hash_2 = Column(String(128), nullable=True)
    security_question_3   = Column(String(256), nullable=True)
    security_answer_hash_3 = Column(String(128), nullable=True)
    security_questions_set = Column(Boolean, default=False, nullable=False)

    # Heartbeat monitoring
    last_heartbeat  = Column(DateTime, nullable=True)

    # Login protection
    login_fail_count  = Column(Integer, default=0, nullable=False)
    login_locked_until = Column(DateTime, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    department = relationship("Department", back_populates="users")
