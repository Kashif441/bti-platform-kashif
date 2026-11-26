"""Hash agent tokens with HMAC-SHA256

Converts the agent_tokens.token column from plaintext to HMAC-SHA256 hex digests.
No schema change is required: both the original secrets.token_hex(32) value and the
SHA-256 digest are exactly 64 hex characters, so String(64) fits both.

UPGRADE (safe):
  Reads every non-revoked token row, computes HMAC-SHA256(plaintext, DB_HMAC_SECRET),
  and writes the digest back.  Existing agents hold the original plaintext in
  agent-config.json and continue to work because the validation path now also
  computes HMAC(incoming) before comparing.

  Prerequisites:
  - DB_HMAC_SECRET must be set in the environment (minimum 32 chars).
  - Run against a backed-up database or a test database; never against live without backup.

DOWNGRADE WARNING — DATA-DESTRUCTIVE:
  HMAC digests cannot be reversed.  Downgrade marks every token as revoked so that
  the application (which no longer hashes on lookup after downgrade) cannot silently
  accept or reject tokens incorrectly.  Agents must be re-provisioned after downgrade.
  Do NOT run downgrade against the live database unless you intend to invalidate
  all active agent sessions.

Revision ID: 024
Revises:     023
Create Date: 2026-11-19
"""
import hashlib
import hmac
import os

import sqlalchemy as sa
from alembic import op

revision = '024'
down_revision = '023'
branch_labels = None
depends_on = None

_MIN_SECRET_LEN = 32


def _require_secret() -> bytes:
    secret = os.environ.get("DB_HMAC_SECRET", "")
    if len(secret) < _MIN_SECRET_LEN:
        raise EnvironmentError(
            "DB_HMAC_SECRET must be set in the environment (minimum "
            f"{_MIN_SECRET_LEN} characters) before running migration 024. "
            "Set it in your .env file or export it, then retry."
        )
    return secret.encode("utf-8")


def upgrade() -> None:
    secret_bytes = _require_secret()

    conn = op.get_bind()

    # Fetch every non-revoked row and convert the stored plaintext to a digest.
    # Idempotency is provided by Alembic's alembic_version table: once revision
    # '024' is recorded there, `alembic upgrade head` will not call upgrade()
    # again.  Running this function manually a second time would double-hash the
    # tokens, so always invoke via `alembic upgrade`, never directly.
    rows = conn.execute(
        sa.text("SELECT id, token FROM agent_tokens WHERE is_revoked = false")
    ).fetchall()

    converted = 0

    for row in rows:
        stored = row[1]  # row.token
        digest = hmac.new(secret_bytes, stored.encode("utf-8"), hashlib.sha256).hexdigest()
        conn.execute(
            sa.text("UPDATE agent_tokens SET token = :digest WHERE id = :id"),
            {"digest": digest, "id": row[0]},
        )
        converted += 1

    # Revoked tokens are left as-is (already unusable; no need to hash them).

    # print() is intentional here — Alembic displays it during migration
    print(f"\n[024] Converted {converted} non-revoked token(s) to HMAC-SHA256 digests.")  # noqa: T201


def downgrade() -> None:
    # Cannot reverse HMAC.  Mark all tokens as revoked so they cannot be used
    # by an application that expects plaintext comparison after downgrade.
    conn = op.get_bind()
    conn.execute(sa.text("UPDATE agent_tokens SET is_revoked = true"))
    print("\n[024] DOWNGRADE: all agent tokens revoked. Agents must be re-provisioned.")  # noqa: T201
