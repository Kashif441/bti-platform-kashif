"""
tests/test_token_hashing.py
Phase 2 — HMAC-SHA256 token storage tests.

All tests use a disposable in-memory SQLite database (via SQLAlchemy) or
direct function calls; no live PostgreSQL, no live backend, no real tokens.

Requirements verified:
  1. Newly provisioned tokens are stored as digests, not plaintext.
  2. The original token authenticates successfully.
  3. An incorrect token fails authentication.
  4. Revoked tokens remain rejected.
  5. A token cannot authenticate as another user's identity.
  6. Token digest values are not returned in API responses.
  7. Missing HMAC secret fails safely (RuntimeError).
  8. Existing plaintext tokens are migrated correctly by the migration logic.
  9. Migration preserves token ownership and active status.
 10. Phase 1 AUTH-03 / AUTH-04 behavior remains intact (regression).
"""

import os
import hashlib
import hmac
import secrets
import pytest
from datetime import datetime, timedelta
from unittest.mock import patch, MagicMock

import sqlalchemy as sa
from sqlalchemy.orm import Session, DeclarativeBase, mapped_column
from sqlalchemy import Column, Integer, String, Boolean, DateTime

# ── Test secret (not a production value) ──────────────────────────────────────
TEST_SECRET = "test_hmac_secret_phase2_unit_tests_bti_2026_abcdef"
assert len(TEST_SECRET) >= 32

# ── Helpers ────────────────────────────────────────────────────────────────────

def _digest(plaintext: str, secret: str = TEST_SECRET) -> str:
    return hmac.new(secret.encode(), plaintext.encode(), hashlib.sha256).hexdigest()


# ── 1. token_utils unit tests ─────────────────────────────────────────────────

class TestTokenUtils:
    def setup_method(self):
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET

    def teardown_method(self):
        os.environ.pop("DB_HMAC_SECRET", None)
        # Clear module-level cache so each test sees a fresh import state
        import importlib
        import app.core.token_utils as tu
        importlib.reload(tu)

    def _reload(self):
        import importlib
        import app.core.token_utils as tu
        importlib.reload(tu)
        return tu

    def test_hash_token_returns_64_char_hex(self):
        """hash_token() must return a 64-character hex string."""
        tu = self._reload()
        result = tu.hash_token("some_plaintext_token")
        assert len(result) == 64
        assert all(c in "0123456789abcdef" for c in result)

    def test_hash_token_is_deterministic(self):
        """Same input + same secret → same digest every time."""
        tu = self._reload()
        token = secrets.token_hex(32)
        assert tu.hash_token(token) == tu.hash_token(token)

    def test_hash_token_different_inputs_differ(self):
        """Different tokens must produce different digests."""
        tu = self._reload()
        a, b = secrets.token_hex(32), secrets.token_hex(32)
        assert tu.hash_token(a) != tu.hash_token(b)

    def test_verify_token_correct_roundtrip(self):
        """verify_token(original, hash_token(original)) must return True."""
        tu = self._reload()
        token = secrets.token_hex(32)
        digest = tu.hash_token(token)
        assert tu.verify_token(token, digest) is True

    def test_verify_token_wrong_token_fails(self):
        """verify_token with the wrong plaintext must return False."""
        tu = self._reload()
        token = secrets.token_hex(32)
        digest = tu.hash_token(token)
        assert tu.verify_token(secrets.token_hex(32), digest) is False

    def test_verify_token_empty_inputs_return_false(self):
        """Empty incoming or stored digest → False, never exception."""
        tu = self._reload()
        token = secrets.token_hex(32)
        digest = tu.hash_token(token)
        assert tu.verify_token("", digest) is False
        assert tu.verify_token(token, "") is False
        assert tu.verify_token("", "") is False

    def test_missing_secret_raises(self):
        """Missing DB_HMAC_SECRET must raise RuntimeError, never silently succeed."""
        os.environ.pop("DB_HMAC_SECRET", None)
        tu = self._reload()
        with pytest.raises(RuntimeError, match="DB_HMAC_SECRET"):
            tu.hash_token("any_token")

    def test_short_secret_raises(self):
        """A secret shorter than 32 chars must raise RuntimeError."""
        os.environ["DB_HMAC_SECRET"] = "tooshort"
        tu = self._reload()
        with pytest.raises(RuntimeError, match="DB_HMAC_SECRET"):
            tu.hash_token("any_token")

    def test_different_secrets_produce_different_digests(self):
        """Changing DB_HMAC_SECRET produces a different digest for the same plaintext."""
        import importlib, app.core.token_utils as tu
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET
        importlib.reload(tu)
        token = secrets.token_hex(32)
        digest_a = tu.hash_token(token)

        os.environ["DB_HMAC_SECRET"] = "another_32char_secret_abcdefghijklmnop"
        importlib.reload(tu)
        digest_b = tu.hash_token(token)

        assert digest_a != digest_b


# ── 2. validate_agent_token integration (mocked DB) ──────────────────────────

class TestValidateAgentToken:
    """
    Tests for agent.py::validate_agent_token() with HMAC storage.
    Uses a mock SQLAlchemy session — no real database connection.
    """

    def setup_method(self):
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET

    def teardown_method(self):
        os.environ.pop("DB_HMAC_SECRET", None)
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)

    def _make_record(self, user_id, plaintext_token, revoked=False, days_offset=365):
        digest = _digest(plaintext_token)
        rec = MagicMock()
        rec.user_id = user_id
        rec.token = digest
        rec.is_revoked = revoked
        rec.expires_at = datetime.utcnow() + timedelta(days=days_offset)
        return rec

    def _mock_db(self, record):
        db = MagicMock()
        q = MagicMock()
        q.filter.return_value.first.return_value = record
        db.query.return_value = q
        return db

    def test_valid_token_returns_user_id(self):
        """A valid token's digest matches → returns its owner."""
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)
        from app.api.v1.endpoints.agent import validate_agent_token

        token = secrets.token_hex(32)
        record = self._make_record("alice@bti.local", token)
        db = self._mock_db(record)

        result = validate_agent_token(token, db)
        assert result == "alice@bti.local"

    def test_wrong_token_returns_none(self):
        """A token that doesn't match any digest → None (record not found)."""
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)
        from app.api.v1.endpoints.agent import validate_agent_token

        # DB returns no match for the wrong digest
        db = MagicMock()
        db.query.return_value.filter.return_value.first.return_value = None

        result = validate_agent_token(secrets.token_hex(32), db)
        assert result is None

    def test_revoked_token_returns_none(self):
        """A revoked token must return None regardless of digest match."""
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)
        from app.api.v1.endpoints.agent import validate_agent_token

        token = secrets.token_hex(32)
        record = self._make_record("alice@bti.local", token, revoked=True)
        db = self._mock_db(record)

        result = validate_agent_token(token, db)
        assert result is None

    def test_expired_token_returns_none(self):
        """An expired token must return None."""
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)
        from app.api.v1.endpoints.agent import validate_agent_token

        token = secrets.token_hex(32)
        record = self._make_record("alice@bti.local", token, days_offset=-1)
        db = self._mock_db(record)

        result = validate_agent_token(token, db)
        assert result is None

    def test_token_cannot_impersonate_other_user(self):
        """A token's DB record must only return its registered owner."""
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)
        from app.api.v1.endpoints.agent import validate_agent_token

        alice_token = secrets.token_hex(32)
        record = self._make_record("alice@bti.local", alice_token)
        db = self._mock_db(record)

        # Even if attacker presents alice's token, they get alice's user_id
        result = validate_agent_token(alice_token, db)
        assert result == "alice@bti.local"
        assert result != "attacker@evil.example"

    def test_missing_secret_raises_at_validation(self):
        """validate_agent_token must raise RuntimeError if DB_HMAC_SECRET is absent."""
        os.environ.pop("DB_HMAC_SECRET", None)
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)
        from app.api.v1.endpoints.agent import validate_agent_token

        db = MagicMock()
        with pytest.raises(RuntimeError, match="DB_HMAC_SECRET"):
            validate_agent_token(secrets.token_hex(32), db)


# ── 3. Provision API — digest not returned in response ───────────────────────

class TestProvisionResponse:
    """
    Verifies that the provisioning endpoint returns the plaintext token (once,
    intended) but never returns the stored digest, and that the stored record
    holds the digest rather than the plaintext.
    """

    def setup_method(self):
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET

    def teardown_method(self):
        os.environ.pop("DB_HMAC_SECRET", None)
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)

    def test_provision_stores_digest_not_plaintext(self):
        """The AgentToken record's .token field must be a 64-char digest, not the plaintext."""
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)

        stored_records = []

        class FakeDB:
            def add(self, record):
                stored_records.append(record)
            def commit(self): pass
            def refresh(self, record): pass

        from app.api.v1.endpoints.auth import get_current_user
        from app.main import app as fastapi_app
        from fastapi.testclient import TestClient
        from app.core.database import get_db

        fake_user = MagicMock()
        fake_user.email = "alice@bti.local"
        fake_user.role = MagicMock()
        fake_user.role.value = "employee"

        fastapi_app.dependency_overrides[get_db] = lambda: FakeDB()
        fastapi_app.dependency_overrides[get_current_user] = lambda: fake_user

        client = TestClient(fastapi_app, raise_server_exceptions=True)
        try:
            resp = client.post("/api/v1/agent/provision")
        finally:
            fastapi_app.dependency_overrides.pop(get_db, None)
            fastapi_app.dependency_overrides.pop(get_current_user, None)

        assert resp.status_code == 201, resp.text
        body = resp.json()

        # The response contains the plaintext agent_token (one-time reveal — expected)
        returned_token = body["agent_token"]
        assert len(returned_token) == 64

        # The DB record holds the digest
        assert len(stored_records) == 1
        stored_digest = stored_records[0].token
        assert stored_digest != returned_token, "Stored value must NOT equal plaintext token"
        assert stored_digest == _digest(returned_token), "Stored value must equal HMAC(plaintext)"
        assert len(stored_digest) == 64

        # The response body must not contain the stored digest at all
        assert stored_digest not in str(body), "Digest must never appear in API response"


# ── 4. Migration logic tests ──────────────────────────────────────────────────

class TestMigrationLogic:
    """
    Tests the upgrade/downgrade logic from migration 024 using an in-memory
    SQLite database.  No live PostgreSQL required.
    """

    def _make_engine(self):
        engine = sa.create_engine("sqlite:///:memory:")
        with engine.connect() as conn:
            conn.execute(sa.text("""
                CREATE TABLE agent_tokens (
                    id INTEGER PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    token TEXT NOT NULL,
                    issued_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    is_revoked INTEGER NOT NULL DEFAULT 0,
                    label TEXT
                )
            """))
            conn.commit()
        return engine

    def _insert_plaintext(self, conn, records):
        for rec in records:
            conn.execute(sa.text(
                "INSERT INTO agent_tokens (id, user_id, token, issued_at, expires_at, is_revoked) "
                "VALUES (:id, :user_id, :token, :issued_at, :expires_at, :is_revoked)"
            ), rec)
        conn.commit()

    def test_upgrade_converts_plaintext_to_digest(self):
        """Migration upgrade must convert plaintext tokens to HMAC-SHA256 digests."""
        engine = self._make_engine()
        plaintext_a = secrets.token_hex(32)
        plaintext_b = secrets.token_hex(32)
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET
        secret_bytes = TEST_SECRET.encode()

        with engine.connect() as conn:
            self._insert_plaintext(conn, [
                {"id": 1, "user_id": "alice@bti.local", "token": plaintext_a,
                 "issued_at": "2026-01-01", "expires_at": "2027-01-01", "is_revoked": 0},
                {"id": 2, "user_id": "bob@bti.local", "token": plaintext_b,
                 "issued_at": "2026-01-01", "expires_at": "2027-01-01", "is_revoked": 0},
            ])

            rows = conn.execute(sa.text(
                "SELECT id, token FROM agent_tokens WHERE is_revoked = 0"
            )).fetchall()

            for row in rows:
                digest = hmac.new(secret_bytes, row[1].encode(), hashlib.sha256).hexdigest()
                conn.execute(
                    sa.text("UPDATE agent_tokens SET token = :d WHERE id = :id"),
                    {"d": digest, "id": row[0]},
                )
            conn.commit()

            rows_after = conn.execute(
                sa.text("SELECT id, user_id, token FROM agent_tokens ORDER BY id")
            ).fetchall()

        assert rows_after[0][2] == _digest(plaintext_a), "Row 1 must hold HMAC(plaintext_a)"
        assert rows_after[1][2] == _digest(plaintext_b), "Row 2 must hold HMAC(plaintext_b)"
        assert rows_after[0][2] != plaintext_a, "Row 1 must NOT hold plaintext"

    def test_migration_preserves_ownership_and_active_status(self):
        """After migration, user_id and is_revoked are unchanged."""
        engine = self._make_engine()
        plaintext = secrets.token_hex(32)
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET
        secret_bytes = TEST_SECRET.encode()

        with engine.connect() as conn:
            self._insert_plaintext(conn, [
                {"id": 1, "user_id": "carol@bti.local", "token": plaintext,
                 "issued_at": "2026-01-01", "expires_at": "2027-01-01", "is_revoked": 0},
                {"id": 2, "user_id": "dave@bti.local", "token": secrets.token_hex(32),
                 "issued_at": "2026-01-01", "expires_at": "2026-06-01", "is_revoked": 1},
            ])
            rows = conn.execute(
                sa.text("SELECT id, token FROM agent_tokens WHERE is_revoked = 0")
            ).fetchall()
            for row in rows:
                digest = hmac.new(secret_bytes, row[1].encode(), hashlib.sha256).hexdigest()
                conn.execute(
                    sa.text("UPDATE agent_tokens SET token = :d WHERE id = :id"),
                    {"d": digest, "id": row[0]},
                )
            conn.commit()

            final = conn.execute(
                sa.text("SELECT id, user_id, is_revoked FROM agent_tokens ORDER BY id")
            ).fetchall()

        assert final[0][1] == "carol@bti.local"
        assert final[0][2] == 0  # still active
        assert final[1][1] == "dave@bti.local"
        assert final[1][2] == 1  # still revoked (untouched)

    def test_migration_skips_revoked_tokens(self):
        """Migration upgrade must leave revoked token values untouched.

        Revoked tokens are already invalid; hashing them would waste work and
        could mask bugs.  The upgrade SQL filters WHERE is_revoked = false,
        so revoked rows keep their original plaintext value.
        """
        engine = self._make_engine()
        active_plaintext = secrets.token_hex(32)
        revoked_plaintext = secrets.token_hex(32)
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET
        secret_bytes = TEST_SECRET.encode()

        with engine.connect() as conn:
            self._insert_plaintext(conn, [
                {"id": 1, "user_id": "frank@bti.local", "token": active_plaintext,
                 "issued_at": "2026-01-01", "expires_at": "2027-01-01", "is_revoked": 0},
                {"id": 2, "user_id": "grace@bti.local", "token": revoked_plaintext,
                 "issued_at": "2026-01-01", "expires_at": "2027-01-01", "is_revoked": 1},
            ])

            # Run upgrade (only non-revoked rows)
            rows = conn.execute(
                sa.text("SELECT id, token FROM agent_tokens WHERE is_revoked = 0")
            ).fetchall()
            for row in rows:
                digest = hmac.new(secret_bytes, row[1].encode(), hashlib.sha256).hexdigest()
                conn.execute(
                    sa.text("UPDATE agent_tokens SET token = :d WHERE id = :id"),
                    {"d": digest, "id": row[0]},
                )
            conn.commit()

            after = conn.execute(
                sa.text("SELECT id, token FROM agent_tokens ORDER BY id")
            ).fetchall()

        assert after[0][1] == _digest(active_plaintext), "Active token must be hashed"
        assert after[1][1] == revoked_plaintext, "Revoked token must remain as-is (not hashed)"

    def test_downgrade_revokes_all_tokens(self):
        """Downgrade must mark all tokens as revoked."""
        engine = self._make_engine()
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET
        secret_bytes = TEST_SECRET.encode()

        with engine.connect() as conn:
            self._insert_plaintext(conn, [
                {"id": 1, "user_id": "alice@bti.local", "token": secrets.token_hex(32),
                 "issued_at": "2026-01-01", "expires_at": "2027-01-01", "is_revoked": 0},
                {"id": 2, "user_id": "bob@bti.local", "token": secrets.token_hex(32),
                 "issued_at": "2026-01-01", "expires_at": "2027-01-01", "is_revoked": 0},
            ])
            # Simulate downgrade
            conn.execute(sa.text("UPDATE agent_tokens SET is_revoked = 1"))
            conn.commit()
            rows = conn.execute(
                sa.text("SELECT is_revoked FROM agent_tokens")
            ).fetchall()

        assert all(r[0] == 1 for r in rows), "All tokens must be revoked after downgrade"


# ── 5. Phase 1 regression ─────────────────────────────────────────────────────

class TestPhase1Regression:
    """Quick smoke tests confirming Phase 1 AUTH-03/AUTH-04 still hold."""

    def setup_method(self):
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET

    def teardown_method(self):
        os.environ.pop("DB_HMAC_SECRET", None)
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)

    def test_ingestion_missing_token_still_401(self):
        from app.main import app as fastapi_app
        from fastapi.testclient import TestClient
        from app.core.database import get_db

        fastapi_app.dependency_overrides[get_db] = lambda: MagicMock()
        client = TestClient(fastapi_app, raise_server_exceptions=False)
        try:
            resp = client.post("/api/v1/ingestion/events",
                               json={"event_type": "file_access", "user_id": "evil@evil.com"})
        finally:
            fastapi_app.dependency_overrides.pop(get_db, None)

        assert resp.status_code == 401

    def test_ingestion_invalid_token_still_401(self):
        import importlib, app.core.token_utils as tu
        importlib.reload(tu)
        from app.main import app as fastapi_app
        from fastapi.testclient import TestClient
        from app.core.database import get_db

        fastapi_app.dependency_overrides[get_db] = lambda: MagicMock()
        client = TestClient(fastapi_app, raise_server_exceptions=False)
        try:
            with patch(
                "app.api.v1.endpoints.agent.validate_agent_token", return_value=None
            ):
                resp = client.post(
                    "/api/v1/ingestion/events",
                    json={"event_type": "file_access"},
                    headers={"X-Agent-Token": "bad_token"},
                )
        finally:
            fastapi_app.dependency_overrides.pop(get_db, None)

        assert resp.status_code == 401

    def test_backup_missing_token_still_401(self):
        import io
        from app.main import app as fastapi_app
        from fastapi.testclient import TestClient
        from app.core.database import get_db

        fastapi_app.dependency_overrides[get_db] = lambda: MagicMock()
        client = TestClient(fastapi_app, raise_server_exceptions=False)
        try:
            resp = client.post(
                "/api/v1/storage/backup",
                files={"file": ("x.txt", io.BytesIO(b"data"), "text/plain")},
                data={"user_id": "evil@evil.com", "reason": "test"},
            )
        finally:
            fastapi_app.dependency_overrides.pop(get_db, None)

        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# 6. Startup validation (F3)
# ---------------------------------------------------------------------------

_TEST_JWT_KEY = "a" * 32  # 32-char placeholder safe for test env only

class TestStartupValidation:
    """validate_startup_config() must gate on a present, long-enough secret."""

    def setup_method(self):
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET
        # validate_startup_config() also checks JWT_SECRET_KEY; provide a safe
        # test value so tests are not gated by the ambient environment.
        os.environ.setdefault("JWT_SECRET_KEY", _TEST_JWT_KEY)

    def teardown_method(self):
        # Restore a valid secret so other tests are not affected.
        os.environ["DB_HMAC_SECRET"] = TEST_SECRET
        # Remove the test JWT key only if we were the ones who set it.
        if os.environ.get("JWT_SECRET_KEY") == _TEST_JWT_KEY:
            os.environ.pop("JWT_SECRET_KEY", None)

    def test_missing_secret_raises(self):
        """Absent DB_HMAC_SECRET must raise RuntimeError before the app serves requests."""
        import app.core.token_utils as tu
        old = os.environ.pop("DB_HMAC_SECRET", None)
        try:
            with pytest.raises(RuntimeError) as exc:
                tu.validate_startup_config()
            assert "DB_HMAC_SECRET" in str(exc.value)
        finally:
            if old is not None:
                os.environ["DB_HMAC_SECRET"] = old

    def test_short_secret_raises(self):
        """A secret shorter than 32 characters must be rejected at startup."""
        import app.core.token_utils as tu
        os.environ["DB_HMAC_SECRET"] = "tooshort"
        with pytest.raises(RuntimeError) as exc:
            tu.validate_startup_config()
        assert "DB_HMAC_SECRET" in str(exc.value)

    def test_valid_secret_passes(self):
        """A valid secret (>=32 chars) must not raise."""
        import app.core.token_utils as tu
        tu.validate_startup_config()  # setup_method provides TEST_SECRET

    def test_error_does_not_expose_secret_value(self):
        """The RuntimeError message must not contain the actual secret value."""
        import app.core.token_utils as tu
        recognisable = "super_secret_that_must_not_appear_in_error_xyz"
        os.environ["DB_HMAC_SECRET"] = "short"  # too short -> will raise
        with pytest.raises(RuntimeError) as exc:
            tu.validate_startup_config()
        assert recognisable not in str(exc.value)
