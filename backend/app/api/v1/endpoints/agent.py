"""
app/api/v1/endpoints/agent.py
Agent provisioning — generate per-user tokens, list, revoke, full bundle download.
"""
import secrets
import logging
import struct
import zlib
import json
import os
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.token_utils import hash_token
from app.models.agent_token import AgentToken
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Agent Provisioning"])

SERVER_URL = os.getenv("BTI_SERVER_URL", "http://localhost:8000/api/v1").rstrip("/")
TOKEN_VALIDITY_DAYS = 365


@router.post("/provision", status_code=201)
def provision_agent(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Generate a unique agent token for the logged-in user.
    Returns a config JSON the agent reads on startup.
    Each call creates a new token — old ones remain valid until revoked.
    """
    token = secrets.token_hex(32)  # 64-char hex — returned once; never re-stored as plaintext
    token_digest = hash_token(token)
    now = datetime.utcnow()
    expires = now + timedelta(days=TOKEN_VALIDITY_DAYS)

    record = AgentToken(
        user_id=current_user.email,
        token=token_digest,          # store digest, never plaintext
        issued_at=now,
        expires_at=expires,
        label=f"Agent for {current_user.email}",
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    logger.info(f"[AGENT] Token provisioned for user={current_user.email} id={record.id}")

    return {
        "token_id":   record.id,
        "user_id":    current_user.email,
        "agent_token": token,
        "server_url": SERVER_URL,
        "issued_at":  now.isoformat(),
        "expires_at": expires.isoformat(),
        "label":      record.label,
    }


@router.get("/tokens", status_code=200)
def list_tokens(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all agent tokens. Admins see all; regular users see only their own."""
    role = current_user.role.value
    if role in ("admin", "it_head"):
        tokens = db.query(AgentToken).order_by(AgentToken.issued_at.desc()).all()
    else:
        tokens = (
            db.query(AgentToken)
            .filter(AgentToken.user_id == current_user.email)
            .order_by(AgentToken.issued_at.desc())
            .all()
        )

    now = datetime.utcnow()
    return [
        {
            "id":         t.id,
            "user_id":    t.user_id,
            "label":      t.label,
            "issued_at":  t.issued_at.isoformat() if t.issued_at else None,
            "expires_at": t.expires_at.isoformat() if t.expires_at else None,
            "is_revoked": t.is_revoked,
            "is_expired": t.expires_at < now if t.expires_at else False,
            "status":     (
                "revoked" if t.is_revoked
                else "expired" if (t.expires_at and t.expires_at < now)
                else "active"
            ),
        }
        for t in tokens
    ]


@router.delete("/tokens/{token_id}", status_code=200)
def revoke_token(
    token_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Revoke an agent token. Admins can revoke any; users can only revoke their own."""
    record = db.query(AgentToken).filter(AgentToken.id == token_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Token not found")

    role = current_user.role.value
    if role not in ("admin", "it_head") and record.user_id != current_user.email:
        raise HTTPException(status_code=403, detail="Not allowed")

    record.is_revoked = True
    db.commit()
    logger.info(f"[AGENT] Token id={token_id} revoked by {current_user.email}")
    return {"status": "revoked", "token_id": token_id}


# Pre-built portable .exe (single file, no extraction needed by the user).
# Built by: cd electron-agent && npm run build  → produces dist/bti-agent.exe
AGENT_EXE_PATH = "/app/agent_bundle/bti-agent.exe"

_ZIP_CHUNK = 1 << 20  # 1 MB read chunks for the exe


def _zip_local_header(name: bytes) -> bytes:
    # General purpose bit 3 = data descriptor follows, so CRC32/sizes are 0 here.
    return struct.pack(
        "<4sHHHHHIIIHH",
        b"PK\x03\x04", 20, 8, 0, 0, 0, 0, 0, 0, len(name), 0,
    ) + name


def _zip_data_descriptor(crc32: int, size: int) -> bytes:
    return struct.pack("<4sIII", b"PK\x07\x08", crc32 & 0xFFFFFFFF, size, size)


def _zip_central_entry(name: bytes, local_offset: int, crc32: int, size: int) -> bytes:
    return struct.pack(
        "<4sHHHHHHIIIHHHHHII",
        b"PK\x01\x02",
        20, 20, 8, 0, 0, 0,
        crc32 & 0xFFFFFFFF, size, size,
        len(name), 0, 0, 0, 0, 0,
        local_offset,
    ) + name


def _zip_eocd(num: int, cd_size: int, cd_offset: int) -> bytes:
    return struct.pack("<4sHHHHIIH", b"PK\x05\x06", 0, 0, num, num, cd_size, cd_offset, 0)


def _stream_agent_zip(exe_path: str, config_bytes: bytes, readme_bytes: bytes):
    """
    Yield a valid ZIP file in 1-MB chunks.
    The exe is read from disk incrementally — never fully buffered in memory.
    Uses ZIP data descriptors so CRC32 is computed on-the-fly while streaming.
    """
    offset = 0
    central = []  # (name_bytes, local_offset, crc32, file_size)

    entries = []
    if os.path.exists(exe_path):
        entries.append((b"bti-agent.exe", exe_path, None))
    entries.append((b"agent-config.json", None, config_bytes))
    entries.append((b"README.txt", None, readme_bytes))

    for name, fpath, data in entries:
        local_off = offset
        hdr = _zip_local_header(name)
        yield hdr
        offset += len(hdr)

        crc = 0
        size = 0

        if fpath:
            with open(fpath, "rb") as f:
                while True:
                    chunk = f.read(_ZIP_CHUNK)
                    if not chunk:
                        break
                    crc = zlib.crc32(chunk, crc)
                    size += len(chunk)
                    yield chunk
        else:
            crc = zlib.crc32(data)
            size = len(data)
            yield data

        offset += size

        dd = _zip_data_descriptor(crc, size)
        yield dd
        offset += len(dd)

        central.append((name, local_off, crc, size))

    cd_offset = offset
    cd_size = 0
    for name, local_off, crc, size in central:
        ce = _zip_central_entry(name, local_off, crc, size)
        yield ce
        cd_size += len(ce)

    yield _zip_eocd(len(central), cd_size, cd_offset)


@router.get("/download", status_code=200)
def download_agent(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Provision a token, then stream a zip with:
      - bti-agent.exe        (portable self-contained Electron app)
      - agent-config.json    (per-user token — agent reads this on startup)

    User extracts both files to the same folder and double-clicks bti-agent.exe.
    No Node.js, npm, or any other software required.
    """
    token = secrets.token_hex(32)  # returned once in ZIP; digest stored in DB
    token_digest = hash_token(token)
    now = datetime.utcnow()
    expires = now + timedelta(days=TOKEN_VALIDITY_DAYS)

    record = AgentToken(
        user_id=current_user.email,
        token=token_digest,          # store digest, never plaintext
        issued_at=now,
        expires_at=expires,
        label=f"Agent for {current_user.email}",
    )
    db.add(record)
    db.commit()

    config = {
        "user_id":     current_user.email,
        "agent_token": token,        # plaintext — appears only in this download ZIP
        "server_url":  SERVER_URL,
        "issued_at":   now.isoformat(),
        "expires_at":  expires.isoformat(),
        "vt_api_key":  "",
    }
    config_bytes = json.dumps(config, indent=2).encode("utf-8")

    readme = (
        "BTI Endpoint Agent\n"
        "==================\n\n"
        "1. Extract both files (bti-agent.exe and agent-config.json) to the same folder.\n"
        "2. Double-click bti-agent.exe.\n"
        "3. Click 'Enable Background Protection'.\n\n"
        "No installation required. agent-config.json is unique to your account.\n\n"
        f"Issued for: {current_user.email}\n"
        f"Expires:    {expires.date()}\n"
    )
    readme_bytes = readme.encode("utf-8")

    if not os.path.exists(AGENT_EXE_PATH):
        logger.warning("[AGENT] bti-agent.exe not found at %s", AGENT_EXE_PATH)

    # Compute exact Content-Length so the browser can show a real progress bar.
    # Each entry contributes: local_header(30+name_len) + data + data_descriptor(16)
    #                       + central_dir_entry(46+name_len)  =>  92 + 2*name_len + data_size
    # Plus end-of-central-directory record: 22 bytes.
    entries_meta = []
    if os.path.exists(AGENT_EXE_PATH):
        entries_meta.append((len(b"bti-agent.exe"), os.path.getsize(AGENT_EXE_PATH)))
    entries_meta.append((len(b"agent-config.json"), len(config_bytes)))
    entries_meta.append((len(b"README.txt"), len(readme_bytes)))
    content_length = sum(92 + 2 * n + s for n, s in entries_meta) + 22

    filename = f"bti-agent-{current_user.email.split('@')[0]}.zip"
    logger.info(f"[AGENT] Bundle download started by {current_user.email} token_id={record.id}")

    return StreamingResponse(
        _stream_agent_zip(AGENT_EXE_PATH, config_bytes, readme_bytes),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(content_length),
        },
    )


def validate_agent_token(token: str, db: Session) -> str | None:
    """Validate a plaintext agent token against stored HMAC digests.

    Hashes the incoming plaintext with HMAC-SHA256, then queries the database
    for a matching digest (agent_tokens.token == digest). Comparison is performed
    by the database equality check, not by hmac.compare_digest.

    Returns the token's registered user_id, or None if invalid/expired/revoked.
    Raises RuntimeError if DB_HMAC_SECRET is not configured.
    """
    from app.core.token_utils import hash_token
    digest = hash_token(token)
    record = db.query(AgentToken).filter(AgentToken.token == digest).first()
    if not record:
        return None
    if record.is_revoked:
        return None
    if record.expires_at and record.expires_at < datetime.utcnow():
        return None
    return record.user_id
