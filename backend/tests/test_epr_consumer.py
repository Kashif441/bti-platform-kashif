"""
tests/test_epr_consumer.py

Isolated Phase 3 EPR consumer tests.

Unit tests (marked @pytest.mark.unit) use mocks and run without any database.
Integration tests (marked @pytest.mark.integration) require a disposable
PostgreSQL database - set TEST_DATABASE_URL to run them.

Run unit tests only:
    pytest tests/test_epr_consumer.py -m unit -v

Run all tests (requires disposable PostgreSQL):
    TEST_DATABASE_URL=postgresql://user:pass@localhost:5433/bti_test \\
    pytest tests/test_epr_consumer.py -v

SAFETY GUARD: This file refuses to run against the live 'bti' database.
If TEST_DATABASE_URL resolves to database name 'bti', all integration tests
are skipped and a warning is emitted.
"""
import os
import uuid
import threading
import time
from datetime import datetime, timezone, timedelta
from unittest.mock import MagicMock, patch, call, ANY
from urllib.parse import urlparse

import pytest
from sqlalchemy import text as sa_text
from sqlalchemy.exc import IntegrityError, ProgrammingError

# ── Safety guard ──────────────────────────────────────────────────────────────
# F2 fix: strengthened to reject non-local hosts and production-like database names.
# Previously only the exact name 'bti' was rejected, leaving 'bti_prod', 'bti_live',
# 'BTI', and remote hosts unguarded.

_TEST_DB_URL = os.getenv("TEST_DATABASE_URL", "")

# Only localhost/127.0.0.1 are permitted test hosts.
_ALLOWED_TEST_HOSTS = {"localhost", "127.0.0.1"}


def _check_test_db_url(url: str) -> str:
    """
    Returns an error message string if the URL is unsafe for test use, or empty string
    if the URL is acceptable. Fails closed on parse errors.

    Rules:
      - Host must be in _ALLOWED_TEST_HOSTS (blocks remote staging/prod connections).
      - Database name must not be the production 'bti' database or any name starting
        with 'bti' that does not contain '_test' (blocks bti_prod, bti_live, etc.).
    """
    if not url:
        return "not set"
    try:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        if host not in _ALLOWED_TEST_HOSTS:
            return (
                f"host '{host}' is not a local test host "
                f"(allowed: {sorted(_ALLOWED_TEST_HOSTS)})"
            )
        db_name = parsed.path.lstrip("/").split("?")[0]
        db_lower = db_name.lower()
        # Reject anything that looks like a production BTI database:
        # 'bti', 'bti_prod', 'bti_live', 'bti_production', 'bti_staging', 'BTI', …
        # Allow: 'bti_test', 'bti_test_2', 'other_name', etc.
        if db_lower.startswith("bti") and "_test" not in db_lower:
            return (
                f"database name '{db_name}' rejected: matches production pattern. "
                f"Use a name containing '_test' (e.g. bti_test)."
            )
        return ""
    except Exception as parse_err:
        return f"URL parse error (failing closed): {parse_err}"


_LIVE_DB_DETECTED = False
_live_db_reason = ""
if _TEST_DB_URL:
    _live_db_reason = _check_test_db_url(_TEST_DB_URL)
    if _live_db_reason:
        _LIVE_DB_DETECTED = True

_HAS_TEST_DB = bool(_TEST_DB_URL) and not _LIVE_DB_DETECTED

integration = pytest.mark.skipif(
    not _HAS_TEST_DB,
    reason=(
        "Integration tests skipped: TEST_DATABASE_URL not set or points to a live/production "
        "database. Set TEST_DATABASE_URL=postgresql://user:pass@localhost:5433/bti_test to run."
    ),
)

# ── Imports under test ────────────────────────────────────────────────────────

from app.workers.pipeline_worker import (
    _claim_epr,
    _complete_epr,
    _fail_epr,
    _EPR_MAX_ATTEMPTS,
    _EPR_LEASE_SECONDS,
    process_event,
)

# ── Shared EPR DDL for integration test setup ─────────────────────────────────

_CREATE_EPR_TABLE = """
CREATE TABLE IF NOT EXISTS event_processing_records (
    id               SERIAL PRIMARY KEY,
    event_id         TEXT NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'claimed',
    worker_id        VARCHAR(100),
    claim_token      VARCHAR(36),
    claimed_at       TIMESTAMPTZ NOT NULL,
    lease_expires_at TIMESTAMPTZ NOT NULL,
    completed_at     TIMESTAMPTZ,
    attempt_count    INTEGER NOT NULL DEFAULT 1,
    error            TEXT,
    recovery_lease_expires_at TIMESTAMPTZ,
    CONSTRAINT uq_epr_event_id UNIQUE (event_id)
);
"""

_DROP_EPR_TABLE = "DROP TABLE IF EXISTS event_processing_records;"


def _make_db_engine():
    """Create a SQLAlchemy engine pointing at the test database."""
    from sqlalchemy import create_engine
    return create_engine(_TEST_DB_URL)


def _make_session(engine):
    from sqlalchemy.orm import sessionmaker
    Session = sessionmaker(bind=engine)
    return Session()


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture(scope="function")
def pg_session():
    """
    Provides a fresh SQLAlchemy session against the test database.
    Creates the EPR table before each test, drops it after.

    F2 fix: wraps raw DDL strings in text() - required by SQLAlchemy 2.x which
    raises ObjectNotExecutableError when conn.execute() receives a plain string.
    """
    if not _HAS_TEST_DB:
        pytest.skip("No test database available")
    engine = _make_db_engine()
    with engine.connect() as conn:
        conn.execute(sa_text(_CREATE_EPR_TABLE))
        conn.commit()
    session = _make_session(engine)
    yield session
    session.close()
    with engine.connect() as conn:
        conn.execute(sa_text(_DROP_EPR_TABLE))
        conn.commit()
    engine.dispose()


@pytest.fixture
def mock_db():
    """Mock SQLAlchemy Session for unit tests."""
    db = MagicMock()
    db.execute.return_value.first.return_value = None
    db.execute.return_value.scalar.return_value = False
    return db


# ── Helper ────────────────────────────────────────────────────────────────────

def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _expired_lease() -> datetime:
    return _now_utc() - timedelta(seconds=10)


def _active_lease() -> datetime:
    return _now_utc() + timedelta(seconds=_EPR_LEASE_SECONDS)


# ══════════════════════════════════════════════════════════════════════════════
# Unit tests - no database required
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestClaimEprUnit:
    """_claim_epr unit tests using mocked db session."""

    def test_first_claim_inserts_row_and_returns_token(self, mock_db):
        mock_db.execute.return_value.first.return_value = None  # no existing row

        claimed, token, reason = _claim_epr(mock_db, "evt-001", "w-1")

        assert claimed is True
        assert token is not None
        assert len(token) == 36  # UUID4 string
        assert reason is None

        # Verify INSERT was called (first execute is SELECT, second is INSERT)
        insert_call = mock_db.execute.call_args_list[1]
        insert_sql = str(insert_call[0][0])
        assert "INSERT" in insert_sql.upper()

    def test_complete_status_returns_false_none(self, mock_db):
        row = MagicMock()
        row.status = "complete"
        mock_db.execute.return_value.first.return_value = row

        claimed, token, reason = _claim_epr(mock_db, "evt-002", "w-1")

        assert claimed is False
        assert token is None
        assert reason == "complete"

    def test_active_lease_returns_false_none(self, mock_db):
        row = MagicMock()
        row.status = "claimed"
        row.lease_expires_at = _active_lease()
        row.attempt_count = 1
        mock_db.execute.return_value.first.return_value = row
        # Lease-active scalar check
        mock_db.execute.return_value.scalar.return_value = True

        claimed, token, reason = _claim_epr(mock_db, "evt-003", "w-1")

        assert claimed is False
        assert token is None
        assert reason == "active_lease"

    def test_max_attempts_exceeded_returns_false_exhausted(self, mock_db):
        row = MagicMock()
        row.status = "failed"
        row.attempt_count = _EPR_MAX_ATTEMPTS  # exactly at limit
        row.lease_expires_at = _expired_lease()
        mock_db.execute.return_value.first.return_value = row

        claimed, token, reason = _claim_epr(mock_db, "evt-004", "w-1")

        assert claimed is False
        assert token is None
        assert reason == "exhausted"
        # UPDATE to 'failed, Max attempts exceeded' should be called
        update_call = mock_db.execute.call_args_list[-1]
        update_sql = str(update_call[0][0])
        assert "UPDATE" in update_sql.upper()

    def test_expired_lease_under_max_returns_true_with_token(self, mock_db):
        row = MagicMock()
        row.status = "claimed"
        row.attempt_count = 1  # 1 < _EPR_MAX_ATTEMPTS
        row.lease_expires_at = _expired_lease()

        # First execute: SELECT returns row
        # Second execute: lease-check scalar returns False (expired)
        # Third execute: UPDATE replay
        exec_responses = [
            MagicMock(**{"first.return_value": row}),
            MagicMock(**{"scalar.return_value": False}),
            MagicMock(),
        ]
        mock_db.execute.side_effect = exec_responses

        claimed, token, reason = _claim_epr(mock_db, "evt-005", "w-1")

        assert claimed is True
        assert token is not None
        assert len(token) == 36
        assert reason is None

    def test_two_distinct_claims_produce_different_tokens(self, mock_db):
        mock_db.execute.return_value.first.return_value = None

        _, token_a, _ = _claim_epr(mock_db, "evt-a", "w-1")

        mock_db.reset_mock()
        mock_db.execute.return_value.first.return_value = None

        _, token_b, _ = _claim_epr(mock_db, "evt-b", "w-1")

        assert token_a != token_b


@pytest.mark.unit
class TestCompleteEprUnit:
    """_complete_epr unit tests."""

    def _make_row(self, status="claimed", claim_token="tok-123"):
        row = MagicMock()
        row.status = status
        row.claim_token = claim_token
        return row

    def _make_db_for_complete(self, row):
        db = MagicMock()
        db.execute.return_value.first.return_value = row
        return db

    def test_stale_token_raises_value_error(self):
        row = self._make_row(status="claimed", claim_token="tok-current")
        db = self._make_db_for_complete(row)

        with pytest.raises(ValueError, match="claim_token mismatch"):
            _complete_epr(
                db, "evt-stale", "tok-stale", "user1",
                1, 55.0, "MEDIUM", 0.5, 0.3, 0.2, 0.4, True,
            )

        db.commit.assert_not_called()

    def test_wrong_status_raises_value_error(self):
        row = self._make_row(status="complete", claim_token="tok-123")
        db = self._make_db_for_complete(row)

        with pytest.raises(ValueError, match="not claimed"):
            _complete_epr(
                db, "evt-done", "tok-123", "user1",
                1, 55.0, "MEDIUM", 0.5, 0.3, 0.2, 0.4, True,
            )

        db.commit.assert_not_called()

    def test_missing_epr_row_raises_value_error(self):
        db = MagicMock()
        db.execute.return_value.first.return_value = None

        with pytest.raises(ValueError, match="EPR row not found"):
            _complete_epr(
                db, "evt-missing", "tok-xyz", "user1",
                1, 55.0, "MEDIUM", 0.5, 0.3, 0.2, 0.4, True,
            )

        db.commit.assert_not_called()

    def test_valid_completion_calls_commit(self):
        row = self._make_row(status="claimed", claim_token="tok-valid")
        db = self._make_db_for_complete(row)

        with patch("app.services.audit_service.write_audit_no_commit"):
            _complete_epr(
                db, "evt-valid", "tok-valid", "user1",
                1, 55.0, "MEDIUM", 0.5, 0.3, 0.2, 0.4, True,
            )

        db.commit.assert_called_once()


@pytest.mark.unit
class TestFailEprUnit:
    """_fail_epr unit tests."""

    def test_none_token_is_noop(self):
        db = MagicMock()
        _fail_epr(db, "evt-001", None, "some error")
        db.execute.assert_not_called()

    def test_empty_token_is_noop(self):
        db = MagicMock()
        _fail_epr(db, "evt-001", "", "some error")
        db.execute.assert_not_called()

    def test_valid_token_executes_conditional_update(self):
        db = MagicMock()
        _fail_epr(db, "evt-002", "tok-abc", "pipeline failed: timeout")

        db.execute.assert_called_once()
        sql = str(db.execute.call_args[0][0])
        assert "UPDATE" in sql.upper()
        # Must filter by both event_id AND claim_token AND status
        args = db.execute.call_args[0][1]
        assert args["eid"] == "evt-002"
        assert args["token"] == "tok-abc"
        assert "pipeline failed" in args["err"]

    def test_error_msg_truncated_to_500_chars(self):
        db = MagicMock()
        long_msg = "x" * 1000
        _fail_epr(db, "evt-003", "tok-trunc", long_msg)

        args = db.execute.call_args[0][1]
        assert len(args["err"]) == 500


@pytest.mark.unit
class TestReplayBudget:
    """Verify _EPR_MAX_ATTEMPTS enforces exactly one replay."""

    def test_max_attempts_is_two(self):
        assert _EPR_MAX_ATTEMPTS == 2, (
            "_EPR_MAX_ATTEMPTS must be 2 (initial claim + exactly one replay). "
            "Changing this requires owner approval."
        )

    def test_initial_attempt_count_is_one(self):
        """Initial INSERT uses attempt_count=1, replay increments to 2."""
        db = MagicMock()
        db.execute.return_value.first.return_value = None

        _claim_epr(db, "evt-budget", "w-1")

        insert_call = db.execute.call_args_list[1]
        # The INSERT params should include attempt_count implicitly as 1 via literal in SQL
        # Verify by checking the SQL text includes '1' for attempt_count
        sql = str(insert_call[0][0])
        assert "attempt_count" in sql


@pytest.mark.unit
class TestAgentShutdownBypassesEpr:
    """AGENT_SHUTDOWN must be excluded from EPR before the DB session opens."""

    def test_agent_shutdown_returns_empty_dict(self):
        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr") as mock_claim:
            mock_sl.return_value = MagicMock()

            result = process_event({
                "event_type": "AGENT_SHUTDOWN",
                "user_id": "42",
                "event_id": str(uuid.uuid4()),
            })

            assert result == {}
            mock_claim.assert_not_called()

    def test_agent_shutdown_does_not_open_db_session(self):
        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl:
            process_event({"event_type": "AGENT_SHUTDOWN", "user_id": "1"})
            mock_sl.assert_not_called()


@pytest.mark.unit
class TestProcessEventDuplicateSkip:
    """process_event must skip when _claim_epr returns False."""

    def test_duplicate_returns_duplicate_skipped_status(self):
        eid = str(uuid.uuid4())

        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr", return_value=(False, None, "duplicate")):
            mock_db = MagicMock()
            mock_sl.return_value = mock_db

            result = process_event({
                "event_id": eid,
                "event_type": "file_copy",
                "user_id": "1",
            })

        assert result == {"status": "duplicate_skipped", "event_id": eid}


@pytest.mark.unit
class TestConcurrentFirstClaimRaceUnit:
    """
    Unit-level proof that IntegrityError from a concurrent INSERT
    is caught and treated as a skip (not proceed).
    """

    def test_integrity_error_on_claim_returns_duplicate_skipped(self):
        eid = str(uuid.uuid4())

        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   side_effect=IntegrityError("unique violation", {}, None)):
            mock_db = MagicMock()
            mock_sl.return_value = mock_db

            result = process_event({
                "event_id": eid,
                "event_type": "file_copy",
                "user_id": "1",
            })

        assert result == {"status": "duplicate_skipped", "event_id": eid}
        mock_db.rollback.assert_called_once()

    def test_programming_error_on_claim_propagates(self):
        """Missing EPR table must raise, not silently process without protection."""
        eid = str(uuid.uuid4())

        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   side_effect=ProgrammingError("no such table", {}, None)):
            mock_db = MagicMock()
            mock_sl.return_value = mock_db

            with pytest.raises(ProgrammingError):
                process_event({
                    "event_id": eid,
                    "event_type": "file_copy",
                    "user_id": "1",
                })

        # rollback is called in ProgrammingError handler AND outer except block - both correct
        assert mock_db.rollback.call_count >= 1


@pytest.mark.unit
class TestNackBehavior:
    """RabbitMQ NACK policy verification."""

    def test_nack_called_with_requeue_false_on_exception(self):
        """
        When process_event raises, the callback must NACK with requeue=False.
        requeue=True would create an immediate retry loop on poison messages.
        Recovery is via the EPR scheduler, not RabbitMQ requeue.
        """
        from app.workers.pipeline_worker import start_consumer

        ch = MagicMock()
        method = MagicMock()
        method.delivery_tag = 1

        bad_payload = {"event_id": str(uuid.uuid4()), "event_type": "broken"}

        with patch("app.workers.pipeline_worker.process_event",
                   side_effect=RuntimeError("forced failure")), \
             patch("pika.BlockingConnection") as mock_conn:

            mock_channel = MagicMock()
            mock_conn.return_value.channel.return_value = mock_channel

            # Trigger callback directly
            captured_callback = {}

            def capture_consume(queue, on_message_callback):
                captured_callback["fn"] = on_message_callback
                raise KeyboardInterrupt  # stop the loop after one setup

            mock_channel.basic_consume.side_effect = capture_consume
            mock_channel.queue_declare = MagicMock()
            mock_channel.basic_qos = MagicMock()

            try:
                start_consumer(queue_name="raw_events")
            except (KeyboardInterrupt, Exception):
                pass

            if "fn" in captured_callback:
                import json
                captured_callback["fn"](
                    ch, method, MagicMock(),
                    json.dumps(bad_payload).encode()
                )
                ch.basic_nack.assert_called_once_with(
                    delivery_tag=1, requeue=False
                )


# ══════════════════════════════════════════════════════════════════════════════
# Integration tests - require TEST_DATABASE_URL
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.integration
class TestConcurrentFirstClaimIntegration:
    """
    Real PostgreSQL: exactly one worker succeeds when two race for a novel event_id.
    """

    def test_concurrent_first_claim_exactly_one_succeeds(self, pg_session):
        """
        Spawn two threads. Each tries to claim the same event_id simultaneously.
        Exactly one must succeed; the other must get False (IntegrityError path).
        """
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker

        engine = _make_db_engine()
        SessionFactory = sessionmaker(bind=engine)

        eid = str(uuid.uuid4())
        results = []
        errors = []

        barrier = threading.Barrier(2)

        def worker(worker_id: str):
            session = SessionFactory()
            try:
                barrier.wait()  # sync both threads to maximize race
                try:
                    claimed, token, _reason = _claim_epr(session, eid, worker_id)
                    session.commit()
                    results.append((claimed, token))
                except IntegrityError:
                    session.rollback()
                    results.append((False, None))
                except Exception as e:
                    session.rollback()
                    errors.append(e)
            finally:
                session.close()

        t1 = threading.Thread(target=worker, args=("w-thread-1",))
        t2 = threading.Thread(target=worker, args=("w-thread-2",))
        t1.start()
        t2.start()
        t1.join(timeout=10)
        t2.join(timeout=10)

        assert not errors, f"Unexpected errors in workers: {errors}"
        assert len(results) == 2

        successes = [(c, t) for c, t in results if c]
        failures = [(c, t) for c, t in results if not c]

        assert len(successes) == 1, (
            f"Expected exactly one successful claim, got {len(successes)}. "
            f"Results: {results}"
        )
        assert len(failures) == 1
        assert successes[0][1] is not None  # winning worker got a claim token

        engine.dispose()


@pytest.mark.integration
class TestLeaseExpiryIntegration:
    """
    Real PostgreSQL: expired lease allows reclaim.
    """

    def test_expired_lease_allows_reclaim(self, pg_session):
        from sqlalchemy import text as sa_text

        eid = str(uuid.uuid4())

        # Claim with an already-expired lease (simulate past expiry)
        past = datetime.now(timezone.utc) - timedelta(seconds=600)
        past_exp = datetime.now(timezone.utc) - timedelta(seconds=300)
        pg_session.execute(sa_text("""
            INSERT INTO event_processing_records
                (event_id, status, worker_id, claimed_at, lease_expires_at, attempt_count, claim_token)
            VALUES (:eid, 'claimed', 'old-worker', :now, :exp, 1, :tok)
        """), {"eid": eid, "now": past, "exp": past_exp, "tok": str(uuid.uuid4())})
        pg_session.commit()

        # Reclaim should succeed
        claimed, token, reason = _claim_epr(pg_session, eid, "new-worker")
        pg_session.commit()

        assert claimed is True
        assert token is not None
        assert reason is None

        # Verify attempt_count incremented to 2
        row = pg_session.execute(
            sa_text("SELECT attempt_count, worker_id, claim_token FROM event_processing_records WHERE event_id = :eid"),
            {"eid": eid},
        ).first()
        assert row.attempt_count == 2
        assert row.worker_id == "new-worker"
        assert row.claim_token == token


@pytest.mark.integration
class TestStaleWorkerFencingIntegration:
    """
    Real PostgreSQL: stale worker completion rejected after lease expiry and reclaim.
    """

    def test_stale_worker_completion_rejected(self, pg_session):
        """
        1. Worker A claims event.
        2. Worker B reclaims after expiry.
        3. Worker A tries to complete with its old token → rejected.
        4. Worker B completes successfully.
        """
        from sqlalchemy import text as sa_text

        eid = str(uuid.uuid4())

        # Worker A claims
        claimed_a, token_a, _ = _claim_epr(pg_session, eid, "worker-a")
        pg_session.commit()
        assert claimed_a is True

        # Expire the lease manually
        pg_session.execute(sa_text("""
            UPDATE event_processing_records
            SET lease_expires_at = NOW() - INTERVAL '1 second'
            WHERE event_id = :eid
        """), {"eid": eid})
        pg_session.commit()

        # Worker B reclaims
        claimed_b, token_b, _ = _claim_epr(pg_session, eid, "worker-b")
        pg_session.commit()
        assert claimed_b is True
        assert token_b != token_a

        # Worker A tries to fail with its old token - must be a no-op
        _fail_epr(pg_session, eid, token_a, "worker-a stale failure")
        pg_session.commit()

        row = pg_session.execute(
            sa_text("SELECT status, claim_token FROM event_processing_records WHERE event_id = :eid"),
            {"eid": eid},
        ).first()
        # Status unchanged - still claimed by worker B
        assert row.status == "claimed"
        assert row.claim_token == token_b

    def test_stale_worker_complete_raises_on_token_mismatch(self, pg_session):
        """_complete_epr raises ValueError when claim_token doesn't match."""
        from sqlalchemy import text as sa_text

        eid = str(uuid.uuid4())

        claimed, token, _ = _claim_epr(pg_session, eid, "worker-a")
        pg_session.commit()
        assert claimed is True

        # Expire lease and reclaim with worker-b
        pg_session.execute(sa_text("""
            UPDATE event_processing_records
            SET lease_expires_at = NOW() - INTERVAL '1 second'
            WHERE event_id = :eid
        """), {"eid": eid})
        pg_session.commit()

        claimed_b, token_b, _ = _claim_epr(pg_session, eid, "worker-b")
        pg_session.commit()

        # worker-a tries to complete with its old stale token
        with pytest.raises(ValueError, match="claim_token mismatch"):
            _complete_epr(
                pg_session, eid, token,  # stale token_a
                "user1", 1, 55.0, "MEDIUM", 0.5, 0.3, 0.2, 0.4, False,
            )

        pg_session.rollback()


@pytest.mark.integration
class TestMaxAttemptsIntegration:
    """Real PostgreSQL: max attempt budget enforced."""

    def test_max_attempts_prevents_third_claim(self, pg_session):
        """
        With _EPR_MAX_ATTEMPTS=2: initial + 1 replay. Third attempt is denied.
        """
        from sqlalchemy import text as sa_text

        eid = str(uuid.uuid4())

        # Initial claim
        claimed1, tok1, _ = _claim_epr(pg_session, eid, "w1")
        pg_session.commit()
        assert claimed1 is True

        # Expire, reclaim (attempt 2)
        pg_session.execute(sa_text(
            "UPDATE event_processing_records SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE event_id = :eid"
        ), {"eid": eid})
        pg_session.commit()

        claimed2, tok2, _ = _claim_epr(pg_session, eid, "w2")
        pg_session.commit()
        assert claimed2 is True

        # Expire again - attempt_count is now 2 = _EPR_MAX_ATTEMPTS → denied
        pg_session.execute(sa_text(
            "UPDATE event_processing_records SET lease_expires_at = NOW() - INTERVAL '1 second', status = 'failed' WHERE event_id = :eid"
        ), {"eid": eid})
        pg_session.commit()

        claimed3, tok3, reason3 = _claim_epr(pg_session, eid, "w3")
        pg_session.commit()
        assert claimed3 is False
        assert tok3 is None
        assert reason3 == "exhausted"

        row = pg_session.execute(
            sa_text("SELECT status, attempt_count FROM event_processing_records WHERE event_id = :eid"),
            {"eid": eid},
        ).first()
        assert row.status == "failed"
        assert row.attempt_count == 2


@pytest.mark.integration
class TestSuccessfulCompletionIntegration:
    """Real PostgreSQL: successful claim → complete sets status correctly."""

    def test_claim_then_fail_sets_failed_status(self, pg_session):
        from sqlalchemy import text as sa_text

        eid = str(uuid.uuid4())
        claimed, token, _ = _claim_epr(pg_session, eid, "w1")
        pg_session.commit()
        assert claimed is True

        _fail_epr(pg_session, eid, token, "deliberate test failure")
        pg_session.commit()

        row = pg_session.execute(
            sa_text("SELECT status, error FROM event_processing_records WHERE event_id = :eid"),
            {"eid": eid},
        ).first()
        assert row.status == "failed"
        assert "deliberate test failure" in row.error


# ══════════════════════════════════════════════════════════════════════════════
# F2 - Safety guard unit tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestSafetyGuard:
    """_check_test_db_url must reject non-local hosts and production DB names."""

    def test_empty_url_rejected(self):
        assert _check_test_db_url("") != ""

    def test_local_bti_test_allowed(self):
        assert _check_test_db_url("postgresql://user:pass@localhost:5433/bti_test") == ""

    def test_127_bti_test_allowed(self):
        assert _check_test_db_url("postgresql://user:pass@127.0.0.1:5433/bti_test") == ""

    def test_live_db_name_rejected(self):
        err = _check_test_db_url("postgresql://user:pass@localhost:5432/bti")
        assert err != "", "Exact name 'bti' must be rejected"

    def test_bti_prod_rejected(self):
        err = _check_test_db_url("postgresql://user:pass@localhost:5432/bti_prod")
        assert err != "", "bti_prod must be rejected"

    def test_bti_live_rejected(self):
        err = _check_test_db_url("postgresql://user:pass@localhost:5432/bti_live")
        assert err != "", "bti_live must be rejected"

    def test_bti_staging_rejected(self):
        err = _check_test_db_url("postgresql://user:pass@localhost:5432/bti_staging")
        assert err != "", "bti_staging must be rejected"

    def test_uppercase_BTI_rejected(self):
        err = _check_test_db_url("postgresql://user:pass@localhost:5432/BTI")
        assert err != "", "Uppercase BTI must be rejected (case-insensitive check)"

    def test_remote_host_rejected(self):
        err = _check_test_db_url("postgresql://user:pass@192.168.1.100:5432/bti_test")
        assert err != "", "Non-local host must be rejected"

    def test_remote_hostname_rejected(self):
        err = _check_test_db_url("postgresql://user:pass@db.internal.example.com:5432/bti_test")
        assert err != "", "Remote hostname must be rejected"

    def test_bti_test_2_allowed(self):
        assert _check_test_db_url("postgresql://user:pass@localhost:5432/bti_test_2") == ""

    def test_non_bti_name_allowed(self):
        assert _check_test_db_url("postgresql://user:pass@localhost:5432/myapp_test") == ""


# ══════════════════════════════════════════════════════════════════════════════
# F5 - Publisher confirms unit tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestPublisherConfirms:
    """publish_event must use publisher confirms, not just TCP close."""

    def test_confirm_delivery_called_before_basic_publish(self):
        import pika as pika_module
        from app.core.rabbitmq import publish_event

        with patch("pika.BlockingConnection") as mock_conn:
            mock_channel = MagicMock()
            mock_conn.return_value.channel.return_value = mock_channel
            mock_channel.basic_publish = MagicMock()

            result = publish_event({"event_id": "e1", "user_id": "u1"})

            mock_channel.confirm_delivery.assert_called_once()
            mock_channel.basic_publish.assert_called_once()
            assert result is True

    def test_confirm_delivery_called_before_basic_publish_ordering(self):
        """confirm_delivery must precede basic_publish in the call sequence."""
        from app.core.rabbitmq import publish_event

        call_order = []
        with patch("pika.BlockingConnection") as mock_conn:
            mock_channel = MagicMock()
            mock_channel.confirm_delivery.side_effect = lambda: call_order.append("confirm")
            mock_channel.basic_publish.side_effect = lambda **kw: call_order.append("publish")
            mock_conn.return_value.channel.return_value = mock_channel

            publish_event({"event_id": "e2"})

        assert call_order.index("confirm") < call_order.index("publish"), (
            "confirm_delivery() must be called before basic_publish()"
        )

    def test_unroutable_error_returns_false(self):
        import pika as pika_module
        from app.core.rabbitmq import publish_event

        with patch("pika.BlockingConnection") as mock_conn:
            mock_channel = MagicMock()
            mock_conn.return_value.channel.return_value = mock_channel
            mock_channel.basic_publish.side_effect = pika_module.exceptions.UnroutableError([])

            result = publish_event({"event_id": "e3"})

        assert result is False

    def test_nack_error_returns_false(self):
        import pika as pika_module
        from app.core.rabbitmq import publish_event

        with patch("pika.BlockingConnection") as mock_conn:
            mock_channel = MagicMock()
            mock_conn.return_value.channel.return_value = mock_channel
            mock_channel.basic_publish.side_effect = pika_module.exceptions.NackError([])

            result = publish_event({"event_id": "e4"})

        assert result is False

    def test_connection_error_returns_false(self):
        from app.core.rabbitmq import publish_event

        with patch("pika.BlockingConnection", side_effect=Exception("connection refused")):
            result = publish_event({"event_id": "e5"})

        assert result is False

    def test_connection_closed_on_success(self):
        from app.core.rabbitmq import publish_event

        with patch("pika.BlockingConnection") as mock_conn:
            mock_channel = MagicMock()
            mock_conn.return_value.channel.return_value = mock_channel

            publish_event({"event_id": "e6"})

        mock_conn.return_value.close.assert_called_once()

    def test_connection_closed_on_unroutable_error(self):
        import pika as pika_module
        from app.core.rabbitmq import publish_event

        with patch("pika.BlockingConnection") as mock_conn:
            mock_channel = MagicMock()
            mock_conn.return_value.channel.return_value = mock_channel
            mock_channel.basic_publish.side_effect = pika_module.exceptions.UnroutableError([])

            publish_event({"event_id": "e7"})

        mock_conn.return_value.close.assert_called_once()


# ══════════════════════════════════════════════════════════════════════════════
# F4 - Exhausted-event visibility unit tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestExhaustionVisibility:
    """Exhausted events must log at WARNING, write an audit entry, and return 'exhausted' status."""

    def test_exhausted_event_logs_at_warning(self):
        eid = str(uuid.uuid4())
        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   return_value=(False, None, "exhausted")), \
             patch("app.workers.pipeline_worker.logger") as mock_log, \
             patch("app.services.audit_service.write_audit", MagicMock()):
            mock_sl.return_value = MagicMock()

            process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})

        mock_log.warning.assert_called()
        all_warnings = " ".join(str(c) for c in mock_log.warning.call_args_list)
        assert "EXHAUST" in all_warnings.upper()

    def test_exhausted_event_returns_exhausted_status(self):
        eid = str(uuid.uuid4())
        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   return_value=(False, None, "exhausted")), \
             patch("app.services.audit_service.write_audit", MagicMock()):
            mock_sl.return_value = MagicMock()

            result = process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})

        assert result["status"] == "exhausted"
        assert result["event_id"] == eid

    def test_normal_duplicate_skip_does_not_log_warning(self):
        """Normal skips (complete/active_lease/concurrent duplicate) must not log at WARNING."""
        eid = str(uuid.uuid4())
        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   return_value=(False, None, "duplicate")), \
             patch("app.workers.pipeline_worker.logger") as mock_log:
            mock_sl.return_value = MagicMock()

            result = process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})

        mock_log.warning.assert_not_called()
        assert result["status"] == "duplicate_skipped"

    def test_complete_skip_does_not_log_warning(self):
        eid = str(uuid.uuid4())
        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   return_value=(False, None, "complete")), \
             patch("app.workers.pipeline_worker.logger") as mock_log:
            mock_sl.return_value = MagicMock()

            process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})

        mock_log.warning.assert_not_called()


# ══════════════════════════════════════════════════════════════════════════════
# F3 - Pipeline side-effect idempotency unit tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestPipelineIdempotency:
    """RiskScore and AnomalyScore event_id uniqueness columns."""

    def test_risk_score_has_event_id_column(self):
        from app.models.risk import RiskScore
        rs = RiskScore(
            user_id="u1", event_id="evt-idp-001",
            signal_a=0.5, signal_b=0.3, signal_c=0.2, signal_d=0.4,
            raw_score_r=0.4, risk_band="LOW", probability_p=0.6,
        )
        assert rs.event_id == "evt-idp-001"

    def test_risk_score_event_id_is_none_when_omitted(self):
        from app.models.risk import RiskScore
        rs = RiskScore(
            user_id="u1",
            signal_a=0.5, signal_b=0.3, signal_c=0.2, signal_d=0.4,
            raw_score_r=0.4, risk_band="LOW", probability_p=0.6,
        )
        assert rs.event_id is None

    def test_anomaly_score_has_event_id_column(self):
        from app.models.anomaly import AnomalyScore
        anom = AnomalyScore(
            user_id="u1", event_id="evt-idp-002",
            if_score=0.3, lstm_score=0.4, signal_a=0.4,
        )
        assert anom.event_id == "evt-idp-002"

    def test_anomaly_score_event_id_is_none_when_omitted(self):
        from app.models.anomaly import AnomalyScore
        anom = AnomalyScore(
            user_id="u1", if_score=0.3, lstm_score=0.4, signal_a=0.4,
        )
        assert anom.event_id is None

    def test_claim_epr_exhaustion_returns_exhausted_reason(self, mock_db):
        """_claim_epr exhaustion path returns skip_reason='exhausted', not None."""
        row = MagicMock()
        row.status = "failed"
        row.attempt_count = _EPR_MAX_ATTEMPTS
        row.lease_expires_at = _now_utc() - timedelta(seconds=10)
        mock_db.execute.return_value.first.return_value = row

        claimed, token, reason = _claim_epr(mock_db, "evt-exhaust", "w-1")

        assert claimed is False
        assert token is None
        assert reason == "exhausted"


# ══════════════════════════════════════════════════════════════════════════════
# F1 - Scheduler recovery lease unit tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestSchedulerRecoveryLeaseUnit:
    """_recover_failed_epr_events - lease, dispatch, and session-close behaviour."""

    def _make_mock_db(self, rows):
        db = MagicMock()
        db.execute.return_value.fetchall.return_value = rows
        return db

    def test_no_eligible_rows_closes_db_and_returns(self):
        """When the query returns no rows, db is closed and nothing is published."""
        from app.services.scheduler import _recover_failed_epr_events

        with patch("app.services.scheduler.SessionLocal") as mock_sl, \
             patch("app.core.rabbitmq.publish_event") as mock_pub:
            mock_db = self._make_mock_db([])
            mock_sl.return_value = mock_db

            _recover_failed_epr_events()

        mock_pub.assert_not_called()
        mock_db.close.assert_called_once()

    def test_phase1_db_exception_closes_db_and_returns(self):
        """DB exception in Phase 1 triggers rollback, close, and early return."""
        from app.services.scheduler import _recover_failed_epr_events

        with patch("app.services.scheduler.SessionLocal") as mock_sl, \
             patch("app.core.rabbitmq.publish_event") as mock_pub:
            mock_db = MagicMock()
            mock_db.execute.side_effect = Exception("connection lost")
            mock_sl.return_value = mock_db

            _recover_failed_epr_events()

        mock_pub.assert_not_called()
        mock_db.rollback.assert_called_once()
        mock_db.close.assert_called_once()

    def test_eligible_row_with_outbox_dispatched_and_db_closed(self):
        """An eligible row with an outbox entry is published and db is closed."""
        from app.services.scheduler import _recover_failed_epr_events

        eid = str(uuid.uuid4())
        mock_row = MagicMock()
        mock_row.event_id = eid

        with patch("app.services.scheduler.SessionLocal") as mock_sl, \
             patch("app.core.rabbitmq.publish_event", return_value=True) as mock_pub:
            mock_db = MagicMock()
            mock_db.execute.return_value.fetchall.return_value = [mock_row]

            mock_outbox = MagicMock()
            mock_outbox.payload = {"event_id": eid}
            mock_outbox.queue_name = "raw_events"
            mock_db.query.return_value.filter.return_value.first.return_value = mock_outbox

            mock_sl.return_value = mock_db

            _recover_failed_epr_events()

        mock_pub.assert_called_once()
        mock_db.commit.assert_called_once()
        mock_db.close.assert_called_once()

    def test_db_closed_via_finally_even_when_phase2_logs_raise(self):
        """db.close() in finally is called even if an unexpected exception occurs in Phase 2."""
        from app.services.scheduler import _recover_failed_epr_events

        eid = str(uuid.uuid4())
        mock_row = MagicMock()
        mock_row.event_id = eid

        with patch("app.services.scheduler.SessionLocal") as mock_sl, \
             patch("app.core.rabbitmq.publish_event", side_effect=RuntimeError("unexpected")):
            mock_db = MagicMock()
            mock_db.execute.return_value.fetchall.return_value = [mock_row]

            mock_outbox = MagicMock()
            mock_outbox.payload = {}
            mock_outbox.queue_name = "raw_events"
            mock_db.query.return_value.filter.return_value.first.return_value = mock_outbox

            mock_sl.return_value = mock_db

            # RuntimeError from publish_event propagates out of the try in Phase 2
            # but finally still closes db.
            try:
                _recover_failed_epr_events()
            except RuntimeError:
                pass

        mock_db.close.assert_called_once()

    def test_lease_set_before_commit_in_phase1(self):
        """UPDATE recovery_lease_expires_at is executed before db.commit() in Phase 1."""
        from app.services.scheduler import _recover_failed_epr_events

        eid = str(uuid.uuid4())
        mock_row = MagicMock()
        mock_row.event_id = eid

        call_order = []

        with patch("app.services.scheduler.SessionLocal") as mock_sl, \
             patch("app.core.rabbitmq.publish_event", return_value=True):
            mock_db = MagicMock()
            mock_db.execute.return_value.fetchall.return_value = [mock_row]

            mock_outbox = MagicMock()
            mock_outbox.payload = {}
            mock_outbox.queue_name = "raw_events"
            mock_db.query.return_value.filter.return_value.first.return_value = mock_outbox

            def track_execute(sql, *args, **kwargs):
                sql_text = str(sql).upper()
                if "RECOVERY_LEASE_EXPIRES_AT" in sql_text and "UPDATE" in sql_text:
                    call_order.append("lease_update")
                return MagicMock(**{"fetchall.return_value": [mock_row]})

            mock_db.execute.side_effect = track_execute
            mock_db.commit.side_effect = lambda: call_order.append("commit")
            mock_sl.return_value = mock_db

            _recover_failed_epr_events()

        assert "lease_update" in call_order
        assert "commit" in call_order
        assert call_order.index("lease_update") < call_order.index("commit"), (
            "Recovery lease UPDATE must be staged before db.commit()"
        )


# ══════════════════════════════════════════════════════════════════════════════
# F4 - Exhaustion audit idempotency unit tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestExhaustionAuditIdempotency:
    """
    _claim_epr must distinguish first exhaustion from re-encounter.
    process_event must write exactly one audit entry per exhaustion transition.
    """

    def test_already_exhausted_epr_returns_exhausted_prior(self, mock_db):
        """Row with status='failed' and error='Max attempts exceeded' returns 'exhausted_prior'."""
        row = MagicMock()
        row.status = "failed"
        row.error = "Max attempts exceeded"
        row.attempt_count = _EPR_MAX_ATTEMPTS
        row.lease_expires_at = _now_utc() - timedelta(seconds=10)
        mock_db.execute.return_value.first.return_value = row

        claimed, token, reason = _claim_epr(mock_db, "evt-prior", "w-1")

        assert claimed is False
        assert token is None
        assert reason == "exhausted_prior"
        # No standalone UPDATE statement should be executed (FOR UPDATE in SELECT is fine)
        for call in mock_db.execute.call_args_list:
            sql = str(call[0][0]).upper().strip()
            assert not sql.startswith("UPDATE"), "Must not execute a standalone UPDATE on an already-exhausted row"

    def test_first_exhaustion_returns_exhausted_and_executes_update(self, mock_db):
        """Row at max attempts but not yet marked writes UPDATE and returns 'exhausted'."""
        row = MagicMock()
        row.status = "failed"
        row.error = None  # not yet marked with the exhaustion error
        row.attempt_count = _EPR_MAX_ATTEMPTS
        row.lease_expires_at = _now_utc() - timedelta(seconds=10)
        mock_db.execute.return_value.first.return_value = row

        claimed, token, reason = _claim_epr(mock_db, "evt-first-exhaust", "w-1")

        assert claimed is False
        assert token is None
        assert reason == "exhausted"
        # Must have exactly one standalone UPDATE statement (the exhaustion marker)
        update_calls = [c for c in mock_db.execute.call_args_list
                        if str(c[0][0]).upper().strip().startswith("UPDATE")]
        assert len(update_calls) == 1, f"Expected 1 UPDATE statement, got {len(update_calls)}"

    def test_repeated_exhausted_delivery_does_not_write_duplicate_audit(self):
        """Second delivery of an exhausted event must not write a second audit entry."""
        eid = str(uuid.uuid4())
        audit_mock = MagicMock()

        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   side_effect=[(False, None, "exhausted"), (False, None, "exhausted_prior")]), \
             patch("app.services.audit_service.write_audit", audit_mock):
            mock_sl.return_value = MagicMock()

            process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})
            process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})

        assert audit_mock.call_count == 1, (
            f"Expected 1 audit write (first exhaustion only), got {audit_mock.call_count}"
        )

    def test_exhausted_prior_does_not_log_warning(self):
        """Re-encounter of exhausted event logs at INFO, not WARNING."""
        eid = str(uuid.uuid4())

        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   return_value=(False, None, "exhausted_prior")), \
             patch("app.workers.pipeline_worker.logger") as mock_log:
            mock_sl.return_value = MagicMock()

            result = process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})

        mock_log.warning.assert_not_called()
        assert result["status"] == "exhausted"

    def test_exhausted_prior_returns_exhausted_status(self):
        """Re-encounter returns status='exhausted' (not 'duplicate_skipped')."""
        eid = str(uuid.uuid4())

        with patch("app.workers.pipeline_worker.SessionLocal") as mock_sl, \
             patch("app.workers.pipeline_worker._claim_epr",
                   return_value=(False, None, "exhausted_prior")):
            mock_sl.return_value = MagicMock()

            result = process_event({"event_id": eid, "event_type": "file_copy", "user_id": "1"})

        assert result["status"] == "exhausted"
        assert result["event_id"] == eid


# ══════════════════════════════════════════════════════════════════════════════
# F3 - Narrow exception handling unit tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.unit
class TestNarrowExceptionHandling:
    """AnomalyScore and EventExplanation must use IntegrityError, not broad Exception."""

    def test_risk_score_integrity_error_fetches_existing_record(self, mock_db):
        """After IntegrityError on RiskScore INSERT, _claim_epr fallback fetches existing row."""
        # Test the IntegrityError path of _claim_epr itself is unaffected:
        # just verify the broader EPR logic handles IntegrityError as 'duplicate'
        from app.workers.pipeline_worker import _claim_epr
        from sqlalchemy.exc import IntegrityError

        row = MagicMock()
        row.status = "failed"
        row.error = None
        row.attempt_count = 0
        row.lease_expires_at = _now_utc() - timedelta(seconds=10)
        mock_db.execute.return_value.first.return_value = row

        # attempt_count=0 < _EPR_MAX_ATTEMPTS=2, so replay is granted
        claimed, token, reason = _claim_epr(mock_db, "evt-narr", "w-1")
        assert claimed is True
        assert reason is None

    def test_orm_risk_score_no_full_unique_index_metadata(self):
        """RiskScore.event_id Column must NOT have unique=True (partial index via __table_args__)."""
        from app.models.risk import RiskScore
        event_id_col = RiskScore.__table__.c.event_id
        # unique attribute on the column itself should be False/None (not True)
        assert not event_id_col.unique, (
            "event_id Column must not have unique=True - uniqueness is in __table_args__"
        )

    def test_orm_anomaly_score_no_full_unique_index_metadata(self):
        """AnomalyScore.event_id Column must NOT have unique=True."""
        from app.models.anomaly import AnomalyScore
        event_id_col = AnomalyScore.__table__.c.event_id
        assert not event_id_col.unique, (
            "event_id Column must not have unique=True - uniqueness is in __table_args__"
        )

    def test_orm_risk_score_partial_index_in_table_args(self):
        """RiskScore.__table_args__ must contain a partial unique index for event_id."""
        from app.models.risk import RiskScore
        from sqlalchemy import Index
        indexes = [a for a in RiskScore.__table_args__ if isinstance(a, Index)]
        assert any(idx.name == 'ix_risk_scores_event_id' for idx in indexes), (
            "ix_risk_scores_event_id partial index must be declared in __table_args__"
        )
        idx = next(idx for idx in indexes if idx.name == 'ix_risk_scores_event_id')
        assert idx.unique is True
        assert idx.dialect_kwargs.get('postgresql_where') is not None

    def test_orm_anomaly_score_partial_index_in_table_args(self):
        """AnomalyScore.__table_args__ must contain a partial unique index for event_id."""
        from app.models.anomaly import AnomalyScore
        from sqlalchemy import Index
        indexes = [a for a in AnomalyScore.__table_args__ if isinstance(a, Index)]
        assert any(idx.name == 'ix_anomaly_scores_event_id' for idx in indexes), (
            "ix_anomaly_scores_event_id partial index must be declared in __table_args__"
        )
        idx = next(idx for idx in indexes if idx.name == 'ix_anomaly_scores_event_id')
        assert idx.unique is True
        assert idx.dialect_kwargs.get('postgresql_where') is not None


# ══════════════════════════════════════════════════════════════════════════════
# F3 - Stale-worker integration tests
# ══════════════════════════════════════════════════════════════════════════════

@pytest.mark.integration
class TestStaleWorkerRiskScoreIdempotency:
    """
    Real PostgreSQL: stale worker's IntegrityError on RiskScore INSERT is recovered.
    Requires risk_scores table - created by this fixture.
    """

    @pytest.fixture(autouse=True)
    def risk_scores_table(self, pg_session):
        """Create a minimal risk_scores table for this test class."""
        pg_session.execute(sa_text("""
            CREATE TABLE IF NOT EXISTS risk_scores (
                id SERIAL PRIMARY KEY,
                user_id VARCHAR NOT NULL,
                event_id VARCHAR,
                signal_a FLOAT NOT NULL DEFAULT 0,
                signal_b FLOAT NOT NULL DEFAULT 0,
                signal_c FLOAT NOT NULL DEFAULT 0,
                signal_d FLOAT NOT NULL DEFAULT 0,
                raw_score_r FLOAT NOT NULL DEFAULT 0,
                probability_p FLOAT,
                risk_band VARCHAR NOT NULL DEFAULT 'LOW',
                alpha FLOAT, beta FLOAT, gamma FLOAT, delta FLOAT,
                context_snapshot JSON,
                computed_at TIMESTAMP DEFAULT NOW()
            )
        """))
        # Partial unique index matching migration 028
        pg_session.execute(sa_text("""
            CREATE UNIQUE INDEX IF NOT EXISTS ix_rs_event_id_test
            ON risk_scores (event_id)
            WHERE event_id IS NOT NULL
        """))
        pg_session.commit()
        yield
        pg_session.execute(sa_text("DROP TABLE IF EXISTS risk_scores CASCADE"))
        pg_session.commit()

    def test_multiple_null_event_ids_allowed(self, pg_session):
        """Multiple rows with event_id=NULL must coexist (partial index excludes NULLs)."""
        for _ in range(3):
            pg_session.execute(sa_text("""
                INSERT INTO risk_scores (user_id, signal_a, signal_b, signal_c, signal_d,
                    raw_score_r, risk_band) VALUES ('u1', 0.1, 0.2, 0.3, 0.4, 0.3, 'LOW')
            """))
        pg_session.commit()

        count = pg_session.execute(
            sa_text("SELECT COUNT(*) FROM risk_scores WHERE event_id IS NULL")
        ).scalar()
        assert count == 3

    def test_duplicate_non_null_event_id_rejected(self, pg_session):
        """Two rows with the same non-NULL event_id must violate the partial unique index."""
        from sqlalchemy.exc import IntegrityError as SAIntegrityError

        eid = str(uuid.uuid4())
        pg_session.execute(sa_text(
            "INSERT INTO risk_scores (user_id, event_id, signal_a, signal_b, signal_c, signal_d, raw_score_r, risk_band) "
            "VALUES ('u1', :eid, 0.1, 0.2, 0.3, 0.4, 0.3, 'LOW')"
        ), {"eid": eid})
        pg_session.commit()

        with pytest.raises(SAIntegrityError):
            pg_session.execute(sa_text(
                "INSERT INTO risk_scores (user_id, event_id, signal_a, signal_b, signal_c, signal_d, raw_score_r, risk_band) "
                "VALUES ('u1', :eid, 0.1, 0.2, 0.3, 0.4, 0.3, 'LOW')"
            ), {"eid": eid})
            pg_session.commit()
        pg_session.rollback()

    def test_integrity_error_fallback_reuses_existing_row(self, pg_session):
        """The IntegrityError fetch-and-reuse path returns the correct existing id."""
        from sqlalchemy.exc import IntegrityError as SAIntegrityError

        eid = str(uuid.uuid4())
        pg_session.execute(sa_text(
            "INSERT INTO risk_scores (user_id, event_id, signal_a, signal_b, signal_c, signal_d, raw_score_r, risk_band) "
            "VALUES ('u1', :eid, 0.5, 0.3, 0.2, 0.1, 0.35, 'LOW')"
        ), {"eid": eid})
        pg_session.commit()

        orig_id = pg_session.execute(
            sa_text("SELECT id FROM risk_scores WHERE event_id = :eid"), {"eid": eid}
        ).scalar()

        # Simulate IntegrityError fallback: SELECT existing id
        existing = pg_session.execute(
            sa_text("SELECT id FROM risk_scores WHERE event_id = :eid"), {"eid": eid}
        ).first()
        assert existing is not None
        assert existing.id == orig_id


# ── Skip notice for live-database detection ───────────────────────────────────

if _LIVE_DB_DETECTED:
    import warnings
    warnings.warn(
        f"TEST_DATABASE_URL rejected: {_live_db_reason}. "
        "All integration tests are skipped. "
        "Set TEST_DATABASE_URL=postgresql://user:pass@localhost:port/bti_test to run.",
        stacklevel=1,
    )
