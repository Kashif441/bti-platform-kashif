"""
app/api/v1/endpoints/auth.py
JWT authentication + invite/approval flow + TOTP + security questions.
"""
import re
import secrets
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel, Field, field_validator

# EmailStr rejects .local / special-use domains — use a regex field instead
_EMAIL_PATTERN = r'^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z0-9]{2,}$'
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import verify_password, hash_password, create_access_token, decode_access_token
from app.core.config import settings
from app.models.user import User, UserRole, AccountStatus
from app.models.audit import AuditLog
from app.services.audit_service import write_audit as _write_audit

logger = logging.getLogger(__name__)
router = APIRouter()

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)

LOGIN_FAIL_LOCKOUT_COUNT = 5
LOGIN_LOCKOUT_MINUTES = 15


# ── Schemas ───────────────────────────────────────────────────────────────────

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    user_id: int
    totp_enabled: bool = False
    security_questions_set: bool = False


class SetPasswordRequest(BaseModel):
    token: str = Field(min_length=1, max_length=256)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if not re.search(r"[A-Z]", v):
            raise ValueError("Password must contain at least one uppercase letter.")
        if not re.search(r"[a-z]", v):
            raise ValueError("Password must contain at least one lowercase letter.")
        if not re.search(r"\d", v):
            raise ValueError("Password must contain at least one digit.")
        if not re.search(r'[!@#$%^&*()\-_=+\[\]{}|;:\'",.<>?/`~]', v):
            raise ValueError("Password must contain at least one special character.")
        return v


class ApproveUserRequest(BaseModel):
    user_id: int = Field(gt=0)


class RejectUserRequest(BaseModel):
    user_id: int = Field(gt=0)
    reason: Optional[str] = Field(default="Account rejected by admin", max_length=500)


class ResendInviteRequest(BaseModel):
    user_id: int = Field(gt=0)


class SetupTotpResponse(BaseModel):
    totp_uri: str
    secret: str


class VerifyTotpRequest(BaseModel):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class SetSecurityQuestionsRequest(BaseModel):
    question_1: str = Field(min_length=10, max_length=256)
    answer_1: str = Field(min_length=2, max_length=128)
    question_2: str = Field(min_length=10, max_length=256)
    answer_2: str = Field(min_length=2, max_length=128)
    question_3: str = Field(min_length=10, max_length=256)
    answer_3: str = Field(min_length=2, max_length=128)


class AnswerSecurityQuestionsRequest(BaseModel):
    email: str = Field(min_length=5, max_length=254, pattern=_EMAIL_PATTERN)
    answer_1: str = Field(min_length=1, max_length=128)
    answer_2: str = Field(min_length=1, max_length=128)
    answer_3: str = Field(min_length=1, max_length=128)


# ── Dependency ────────────────────────────────────────────────────────────────

def get_current_user(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated",
                            headers={"WWW-Authenticate": "Bearer"})
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token",
                            headers={"WWW-Authenticate": "Bearer"})
    user_id = payload.get("sub")
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed token")

    user = db.query(User).filter(User.id == int(user_id)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    # Check JWT blacklist — set by heartbeat monitor on force-logout
    import redis as redis_lib
    r = redis_lib.from_url(settings.REDIS_URL)
    if r.exists(f"jwt_blacklist:{user.id}"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session terminated. Your monitoring agent stopped. Please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if user.account_status in (AccountStatus.suspended, AccountStatus.under_review,
                                AccountStatus.suspicious, AccountStatus.pending_invite,
                                AccountStatus.pending_approval):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail=f"Account {user.account_status.value}")
    return user


# ── Login ─────────────────────────────────────────────────────────────────────

@router.post("/login", response_model=TokenResponse)
def login(
    form: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.email == form.username).first()

    # Generic error for unknown email — don't reveal existence
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    # Login lockout check
    if user.login_locked_until and datetime.utcnow() < user.login_locked_until:
        remaining = int((user.login_locked_until - datetime.utcnow()).total_seconds() / 60) + 1
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                            detail=f"Account locked. Try again in {remaining} minute(s).")

    if not user.hashed_password or not verify_password(form.password, user.hashed_password):
        user.login_fail_count = (user.login_fail_count or 0) + 1
        if user.login_fail_count >= LOGIN_FAIL_LOCKOUT_COUNT:
            user.login_locked_until = datetime.utcnow() + timedelta(minutes=LOGIN_LOCKOUT_MINUTES)
            user.login_fail_count = 0
            db.commit()
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                                detail=f"Too many failed attempts. Account locked for {LOGIN_LOCKOUT_MINUTES} minutes.")
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    # Reset fail counter on successful password
    user.login_fail_count = 0
    user.login_locked_until = None

    # Account status gate — suspended/suspicious go to security challenge
    if user.account_status in (AccountStatus.suspended, AccountStatus.suspicious):
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"SECURITY_CHALLENGE:{user.account_status.value}",
        )

    # Cooldown gate — block login for 15 min after self-service reactivation
    import redis as redis_lib
    _r = redis_lib.from_url(settings.REDIS_URL)
    _ttl = _r.ttl(f"reactivation_cooldown:{user.id}")
    if _ttl > 0:
        mins = (_ttl // 60) + 1
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"REACTIVATION_COOLDOWN:{_ttl}",
        )

    if user.account_status == AccountStatus.pending_invite:
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Account not activated — check your email for the invite link.")

    if user.account_status == AccountStatus.pending_approval:
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Account pending admin approval.")

    if user.account_status == AccountStatus.under_review:
        db.commit()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Account under review by IT Head.")

    _audit(db, user.email, "USER_LOGIN", "USER", user.id, {"role": user.role.value})
    db.commit()
    token = create_access_token({"sub": str(user.id), "role": user.role.value})
    return TokenResponse(
        access_token=token,
        role=user.role.value,
        user_id=user.id,
        totp_enabled=user.totp_enabled,
        security_questions_set=user.security_questions_set,
    )


# ── Refresh / Me ──────────────────────────────────────────────────────────────

@router.post("/logout")
def logout(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _audit(db, current_user.email, "USER_LOGOUT", "USER", current_user.id, {"role": current_user.role.value})
    db.commit()
    return {"message": "Logged out."}


@router.post("/refresh", response_model=TokenResponse)
def refresh_token(current_user: User = Depends(get_current_user)):
    token = create_access_token({"sub": str(current_user.id), "role": current_user.role.value})
    return TokenResponse(access_token=token, role=current_user.role.value, user_id=current_user.id,
                         totp_enabled=current_user.totp_enabled,
                         security_questions_set=current_user.security_questions_set)


@router.get("/me")
def get_me(current_user: User = Depends(get_current_user)):
    return {
        "user_id":               current_user.id,
        "username":              current_user.email,
        "full_name":             current_user.full_name,
        "role":                  current_user.role.value,
        "department_id":         current_user.department_id,
        "is_suspended":          current_user.is_suspended,
        "account_status":        current_user.account_status.value,
        "totp_enabled":          current_user.totp_enabled,
        "security_questions_set": current_user.security_questions_set,
    }


# ── Invite: set password ──────────────────────────────────────────────────────

@router.post("/set-password")
def set_password(req: SetPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.invite_token == req.token).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired invite token.")
    if user.invite_token_expiry and datetime.utcnow() > user.invite_token_expiry:
        raise HTTPException(status_code=400, detail="Invite token has expired. Ask IT Head to resend.")

    user.hashed_password = hash_password(req.password)
    user.invite_token = None
    user.invite_token_expiry = None
    user.account_status = AccountStatus.pending_approval

    _audit(db, "SYSTEM", "INVITE_PASSWORD_SET", "USER", user.id,
           {"email": user.email})

    # Notify all admins
    _notify_admins_of_pending_approval(db, user)

    db.commit()
    return {"message": "Password set. Waiting for admin approval before you can log in."}


def _notify_admins_of_pending_approval(db: Session, user: User):
    from app.services.email_service import send_approval_notification_to_admin
    admins = db.query(User).filter(User.role == UserRole.admin,
                                   User.account_status == AccountStatus.active).all()
    for admin in admins:
        send_approval_notification_to_admin(admin.email, user.full_name, user.email)


# ── Approve / Reject account ──────────────────────────────────────────────────

@router.post("/approve-user")
def approve_user(
    req: ApproveUserRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != UserRole.admin:
        raise HTTPException(status_code=403, detail="Admin access required.")

    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.account_status not in (AccountStatus.pending_approval, AccountStatus.under_review):
        raise HTTPException(status_code=400, detail=f"User status is '{user.account_status.value}', cannot approve.")

    user.account_status = AccountStatus.active
    user.is_suspended = False
    user.suspended_at = None

    _audit(db, str(current_user.id), "USER_APPROVED", "USER", user.id,
           {"approved_by": current_user.email})

    from app.services.email_service import send_account_approved_email
    send_account_approved_email(user.email, user.full_name)
    db.commit()
    return {"message": f"User {user.email} approved and activated."}


@router.post("/reject-user")
def reject_user(
    req: RejectUserRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != UserRole.admin:
        raise HTTPException(status_code=403, detail="Admin access required.")

    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    user.account_status = AccountStatus.pending_invite  # reset so IT Head can resend invite
    user.hashed_password = None

    _audit(db, str(current_user.id), "USER_REJECTED", "USER", user.id,
           {"reason": req.reason, "rejected_by": current_user.email})
    db.commit()
    return {"message": f"User {user.email} rejected."}


# ── Reactivate user (IT Head) ─────────────────────────────────────────────────

@router.post("/reactivate-user")
def reactivate_user(
    req: ApproveUserRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """IT Head manually reactivates a suspended/under_review account."""
    if current_user.role not in (UserRole.it_head, UserRole.admin):
        raise HTTPException(status_code=403, detail="IT Head or Admin access required.")

    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.account_status not in (AccountStatus.under_review, AccountStatus.suspended, AccountStatus.suspicious):
        raise HTTPException(status_code=400,
                            detail=f"User status is '{user.account_status.value}', cannot reactivate.")

    user.account_status = AccountStatus.active
    user.is_suspended = False
    user.suspended_at = None

    _audit(db, str(current_user.id), "USER_REACTIVATED", "USER", user.id,
           {"reactivated_by": current_user.email},
           before={"account_status": "suspended"}, after={"account_status": "active"})

    from app.services.email_service import send_account_approved_email
    send_account_approved_email(user.email, user.full_name)
    db.commit()
    return {"message": f"User {user.email} reactivated successfully."}


# ── Resend invite ─────────────────────────────────────────────────────────────

@router.post("/resend-invite")
def resend_invite(
    req: ResendInviteRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role not in (UserRole.it_head, UserRole.admin):
        raise HTTPException(status_code=403, detail="IT Head or Admin access required.")

    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    token = secrets.token_urlsafe(32)
    user.invite_token = token
    user.invite_token_expiry = datetime.utcnow() + timedelta(hours=24)
    user.account_status = AccountStatus.pending_invite

    _audit(db, str(current_user.id), "INVITE_RESENT", "USER", user.id,
           {"resent_by": current_user.email})

    from app.services.email_service import send_invite_email
    send_invite_email(user.email, user.full_name, token)
    db.commit()
    return {"message": f"Invite resent to {user.email}."}


# ── TOTP setup ────────────────────────────────────────────────────────────────

@router.post("/setup-totp", response_model=SetupTotpResponse)
def setup_totp(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from app.services.totp_service import generate_totp_secret, get_totp_uri
    secret = generate_totp_secret()
    uri = get_totp_uri(secret, current_user.email)
    current_user.totp_secret = secret
    current_user.totp_enabled = False  # only enabled after first successful verify
    db.commit()
    return SetupTotpResponse(totp_uri=uri, secret=secret)


@router.post("/confirm-totp")
def confirm_totp(
    req: VerifyTotpRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Called after scanning QR code to confirm setup is working."""
    if not current_user.totp_secret:
        raise HTTPException(status_code=400, detail="TOTP not set up. Call /setup-totp first.")
    from app.services.totp_service import verify_totp_code
    if not verify_totp_code(current_user.totp_secret, req.code):
        raise HTTPException(status_code=400, detail="Invalid TOTP code.")
    current_user.totp_enabled = True
    _audit(db, str(current_user.id), "TOTP_ENABLED", "USER", current_user.id, {})
    db.commit()
    return {"message": "Google Authenticator linked successfully."}


@router.post("/verify-totp")
def verify_totp(
    req: VerifyTotpRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Verify TOTP before vault access. Tracks failed attempts in Redis."""
    if not current_user.totp_enabled or not current_user.totp_secret:
        raise HTTPException(status_code=400, detail="TOTP not enabled on this account.")

    import redis as redis_lib
    r = redis_lib.from_url(settings.REDIS_URL)
    fail_key = f"totp_fail:{current_user.id}"
    lock_key = f"totp_lock:{current_user.id}"

    if r.exists(lock_key):
        ttl = r.ttl(lock_key)
        raise HTTPException(status_code=429,
                            detail=f"Vault locked after too many failed attempts. Try again in {ttl}s.")

    from app.services.totp_service import verify_totp_code
    if not verify_totp_code(current_user.totp_secret, req.code):
        fails = r.incr(fail_key)
        r.expire(fail_key, 300)
        remaining = settings.VAULT_TOTP_FAIL_LIMIT - int(fails)
        if remaining <= 0:
            r.setex(lock_key, settings.VAULT_LOCK_MINUTES * 60, "locked")
            r.delete(fail_key)
            # Notify admins
            _notify_admins_vault_lockout(db, current_user)
            raise HTTPException(status_code=429,
                                detail=f"Vault locked for {settings.VAULT_LOCK_MINUTES} minutes after too many failed attempts.")
        raise HTTPException(status_code=400,
                            detail=f"Invalid TOTP code. {remaining} attempt(s) remaining.")

    r.delete(fail_key)
    _audit(db, str(current_user.id), "VAULT_TOTP_VERIFIED", "STORAGE", current_user.id, {})
    db.commit()

    # Issue a short-lived vault session token (10 min) in Redis
    vault_session_key = f"vault_session:{current_user.id}"
    r.setex(vault_session_key, settings.VAULT_LOCK_MINUTES * 60, "granted")

    return {"message": "TOTP verified. Vault access granted.", "vault_session_minutes": 10}


def _notify_admins_vault_lockout(db: Session, user: User):
    from app.services.email_service import _send
    admins = db.query(User).filter(User.role == UserRole.admin,
                                   User.account_status == AccountStatus.active).all()
    for admin in admins:
        _send(admin.email, f"BTI — Vault Locked: {user.full_name}",
              f"<p>User <b>{user.full_name}</b> ({user.email}) has been locked out of their vault "
              f"after {settings.VAULT_TOTP_FAIL_LIMIT} failed TOTP attempts.</p>")


# ── Security questions setup ───────────────────────────────────────────────────

@router.post("/set-security-questions")
def set_security_questions(
    req: SetSecurityQuestionsRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.security_question_1 = req.question_1
    current_user.security_answer_hash_1 = _hash_answer(req.answer_1)
    current_user.security_question_2 = req.question_2
    current_user.security_answer_hash_2 = _hash_answer(req.answer_2)
    current_user.security_question_3 = req.question_3
    current_user.security_answer_hash_3 = _hash_answer(req.answer_3)
    current_user.security_questions_set = True
    _audit(db, str(current_user.id), "SECURITY_QUESTIONS_SET", "USER", current_user.id, {})
    db.commit()
    return {"message": "Security questions saved."}


@router.get("/security-questions")
def get_security_questions(email: str, db: Session = Depends(get_db)):
    """Public endpoint — returns questions (not answers) for suspended user login challenge."""
    user = db.query(User).filter(User.email == email).first()
    if not user or not user.security_questions_set:
        raise HTTPException(status_code=404, detail="No security questions set for this account.")
    return {
        "question_1": user.security_question_1,
        "question_2": user.security_question_2,
        "question_3": user.security_question_3,
    }


@router.post("/answer-security-questions")
def answer_security_questions(req: AnswerSecurityQuestionsRequest, db: Session = Depends(get_db)):
    """
    Step 1 of suspended-account recovery.
    Verifies 3 security question answers; returns a short-lived challenge_token.
    Does NOT change account status yet — status changes only after TOTP + consent.
    """
    import redis as redis_lib
    import json as _json

    user = db.query(User).filter(User.email == req.email).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid request.")

    if user.account_status not in (AccountStatus.suspended, AccountStatus.suspicious):
        raise HTTPException(status_code=400, detail="Account is not in a security challenge state.")

    if not user.security_questions_set:
        raise HTTPException(status_code=400,
                            detail="No security questions set. Contact your administrator.")

    if not (_check_answer(req.answer_1, user.security_answer_hash_1) and
            _check_answer(req.answer_2, user.security_answer_hash_2) and
            _check_answer(req.answer_3, user.security_answer_hash_3)):
        _audit(db, user.email, "SECURITY_CHALLENGE_FAILED", "USER", user.id, {})
        db.commit()
        raise HTTPException(status_code=400, detail="Incorrect answers. Contact your IT Head.")

    _audit(db, user.email, "SECURITY_CHALLENGE_QUESTIONS_PASSED", "USER", user.id, {})
    db.commit()

    # Issue a short-lived challenge token (15 min) stored in Redis
    challenge_token = secrets.token_urlsafe(32)
    r = redis_lib.from_url(settings.REDIS_URL)
    r.setex(
        f"challenge:{challenge_token}",
        900,  # 15 minutes
        _json.dumps({"user_id": user.id, "step": "totp_needed"}),
    )

    return {
        "challenge_token": challenge_token,
        "totp_enabled": user.totp_enabled,
    }


class ChallengeVerifyTotpRequest(BaseModel):
    challenge_token: str
    totp_code: str = Field(min_length=6, max_length=6)


@router.post("/challenge-verify-totp")
def challenge_verify_totp(req: ChallengeVerifyTotpRequest, db: Session = Depends(get_db)):
    """
    Step 2 of suspended-account recovery.
    Verifies the TOTP code using the challenge_token from step 1.
    """
    import redis as redis_lib
    import json as _json
    import pyotp

    r = redis_lib.from_url(settings.REDIS_URL)
    raw = r.get(f"challenge:{req.challenge_token}")
    if not raw:
        raise HTTPException(status_code=400, detail="Challenge session expired or invalid.")

    state = _json.loads(raw)
    if state.get("step") != "totp_needed":
        raise HTTPException(status_code=400, detail="Invalid challenge step.")

    user = db.query(User).filter(User.id == state["user_id"]).first()
    if not user:
        raise HTTPException(status_code=400, detail="User not found.")

    if not user.totp_enabled or not user.totp_secret:
        raise HTTPException(status_code=400, detail="TOTP not set up for this account.")

    totp = pyotp.TOTP(user.totp_secret)
    if not totp.verify(req.totp_code, valid_window=1):
        _audit(db, user.email, "SECURITY_CHALLENGE_TOTP_FAILED", "USER", user.id, {})
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid authenticator code.")

    # Advance challenge to consent step
    state["step"] = "consent_needed"
    r.setex(f"challenge:{req.challenge_token}", 900, _json.dumps(state))

    _audit(db, user.email, "SECURITY_CHALLENGE_TOTP_PASSED", "USER", user.id, {})
    db.commit()
    return {"ok": True}


class ChallengeConsentRequest(BaseModel):
    challenge_token: str
    consent: bool


@router.post("/challenge-complete")
def challenge_complete(req: ChallengeConsentRequest, db: Session = Depends(get_db)):
    """
    Step 3 of suspended-account recovery.
    User accepts responsibility consent → account reactivated, IT Head notified, JWT issued.
    """
    import redis as redis_lib
    import json as _json

    if not req.consent:
        raise HTTPException(status_code=400, detail="You must accept the consent to proceed.")

    r = redis_lib.from_url(settings.REDIS_URL)
    raw = r.get(f"challenge:{req.challenge_token}")
    if not raw:
        raise HTTPException(status_code=400, detail="Challenge session expired or invalid.")

    state = _json.loads(raw)
    if state.get("step") != "consent_needed":
        raise HTTPException(status_code=400, detail="Invalid challenge step.")

    user = db.query(User).filter(User.id == state["user_id"]).first()
    if not user:
        raise HTTPException(status_code=400, detail="User not found.")

    # Reactivate account
    user.account_status = AccountStatus.active
    user.is_suspended = False
    user.suspended_at = None

    _audit(db, user.email, "SECURITY_CHALLENGE_PASSED", "USER", user.id,
           {"consent_accepted": True, "reactivated_by": "self"},
           before={"account_status": "suspended"}, after={"account_status": "active"})

    # Notify all IT Heads
    from app.services.email_service import send_reactivation_request_to_it_head
    it_heads = db.query(User).filter(
        User.role == UserRole.it_head,
        User.account_status == AccountStatus.active,
    ).all()
    for it_head in it_heads:
        send_reactivation_request_to_it_head(it_head.email, user.full_name, user.email)

    db.commit()

    # Clean up Redis challenge token
    r.delete(f"challenge:{req.challenge_token}")

    # Enforce 15-minute cooldown before login is permitted
    COOLDOWN_SECONDS = 900
    r.setex(f"reactivation_cooldown:{user.id}", COOLDOWN_SECONDS, "cooling")

    return {
        "cooldown": True,
        "cooldown_seconds": COOLDOWN_SECONDS,
        "message": (
            "Your identity has been verified and your account has been reactivated. "
            "For security reasons, please wait 15 minutes before logging in."
        ),
    }


# ── TOTP reset via security questions ─────────────────────────────────────────

class ResetTotpRequest(BaseModel):
    email: str = Field(min_length=5, max_length=254, pattern=_EMAIL_PATTERN)
    password: str = Field(min_length=1, max_length=128)
    answer_1: str = Field(min_length=1, max_length=128)
    answer_2: str = Field(min_length=1, max_length=128)
    answer_3: str = Field(min_length=1, max_length=128)


@router.post("/reset-totp")
def reset_totp_via_questions(req: ResetTotpRequest, db: Session = Depends(get_db)):
    """
    Employee self-service TOTP reset.
    Requires: correct password + all 3 security question answers.
    Resets totp_secret/totp_enabled so they can re-enroll.
    Notifies all IT Heads by email.
    """
    user = db.query(User).filter(User.email == req.email).first()
    if not user or not user.hashed_password:
        raise HTTPException(status_code=400, detail="Invalid email or account not set up.")

    if user.account_status not in (AccountStatus.active, AccountStatus.under_review):
        raise HTTPException(status_code=400, detail="Account is not active.")

    if not verify_password(req.password, user.hashed_password):
        _audit(db, req.email, "TOTP_RESET_FAILED_BAD_PASSWORD", "USER", user.id, {})
        db.commit()
        raise HTTPException(status_code=400, detail="Incorrect password.")

    if not user.security_questions_set:
        raise HTTPException(status_code=400, detail="No security questions set. Contact your IT Head.")

    if not (_check_answer(req.answer_1, user.security_answer_hash_1) and
            _check_answer(req.answer_2, user.security_answer_hash_2) and
            _check_answer(req.answer_3, user.security_answer_hash_3)):
        _audit(db, req.email, "TOTP_RESET_FAILED_BAD_ANSWERS", "USER", user.id, {})
        db.commit()
        raise HTTPException(status_code=400, detail="One or more answers are incorrect.")

    # Reset TOTP — user will be forced through /setup-totp on next login
    user.totp_secret = None
    user.totp_enabled = False
    _audit(db, req.email, "TOTP_RESET_VIA_SECURITY_QUESTIONS", "USER", user.id, {})

    # Notify all IT Heads
    from app.services.email_service import _send
    it_heads = db.query(User).filter(
        User.role == UserRole.it_head,
        User.account_status == AccountStatus.active,
    ).all()
    for it_head in it_heads:
        _send(
            it_head.email,
            f"BTI — TOTP Reset: {user.full_name}",
            f"""<p>This is a security notification.</p>
            <p>User <b>{user.full_name}</b> ({user.email}) has reset their Google Authenticator
            via security questions.</p>
            <p>They will re-enroll on their next login.</p>
            <p>If this was not expected, suspend the account immediately from the admin panel.</p>""",
        )

    db.commit()
    return {"message": "TOTP reset successful. You can now re-enroll your authenticator app on next login."}


# ── Helpers ───────────────────────────────────────────────────────────────────

def _hash_answer(answer: str) -> str:
    return bcrypt.hashpw(answer.strip().lower().encode(), bcrypt.gensalt()).decode()


def _check_answer(answer: str, hashed: Optional[str]) -> bool:
    if not hashed:
        return False
    return bcrypt.checkpw(answer.strip().lower().encode(), hashed.encode())


def _audit(db: Session, actor: str, action: str, entity_type: str, entity_id: int, detail: dict,
           before: dict = None, after: dict = None):
    try:
        _write_audit(db, actor=actor, action=action, entity_type=entity_type,
                     entity_id=entity_id, detail=detail, before=before, after=after)
    except Exception as e:
        logger.warning("AuditLog write failed: %s", e)
