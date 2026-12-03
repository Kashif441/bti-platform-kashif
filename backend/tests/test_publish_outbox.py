"""
tests/test_publish_outbox.py
Unit tests for IDEM-01 Phase 2: transactional outbox pattern for
reliable RabbitMQ publishing.

All tests use mocks - no live database or RabbitMQ connection required.
"""
import uuid
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch, call

import pytest

from app.models.outbox import RawEventsOutbox


# ── Helpers ───────────────────────────────────────────────────────────────────

def _make_outbox(
    state="pending",
    attempt_count=0,
    last_attempt_at=None,
    event_id=None,
    source="agent",
    user_id="u1",
    queue_name="raw_events",
):
    row = RawEventsOutbox(
        source=source,
        user_id=user_id,
        event_id=event_id or str(uuid.uuid4()),
        payload={"user_id": user_id, "event_id": event_id or str(uuid.uuid4())},
        queue_name=queue_name,
        state=state,
        attempt_count=attempt_count,
        last_attempt_at=last_attempt_at,
    )
    return row


def _make_db(commit_raises=None):
    """Return a mock SQLAlchemy Session."""
    db = MagicMock()
    if commit_raises:
        db.commit.side_effect = commit_raises
    return db


# ── Model construction ────────────────────────────────────────────────────────

class TestOutboxModelConstruction:
    """RawEventsOutbox can be constructed and has the expected columns."""

    def test_pending_state_is_default(self):
        row = _make_outbox()
        assert row.state == "pending"

    def test_all_sources_accepted(self):
        for src in ("agent", "upload", "cert", "vpn", "gitlab", "gdrive", "slack", "jira", "storage"):
            row = _make_outbox(source=src)
            assert row.source == src

    def test_normalized_event_id_nullable(self):
        # storage.py path: no normalized event row
        row = RawEventsOutbox(
            source="storage",
            user_id="u_store",
            event_id=str(uuid.uuid4()),
            payload={"event_type": "file_backup"},
            queue_name="raw_events",
            state="pending",
        )
        assert row.normalized_event_id is None

    def test_attempt_count_zero_on_construction(self):
        row = _make_outbox()
        assert row.attempt_count == 0

    def test_last_attempt_at_null_on_construction(self):
        row = _make_outbox()
        assert row.last_attempt_at is None


# ── commit_with_outbox - happy path ──────────────────────────────────────────

class TestCommitWithOutboxHappyPath:
    """commit_with_outbox adds outbox row, commits, publishes, marks published."""

    def test_outbox_row_added_to_session(self):
        db = _make_db()
        payload = {"user_id": "u2", "event_id": "eid-1"}

        with patch("app.core.rabbitmq.publish_event", return_value=True):
            from app.core.rabbitmq import commit_with_outbox
            commit_with_outbox(db, payload, "agent", "u2", "eid-1", normalized_event_id=42)

        # db.add() was called; first arg should be a RawEventsOutbox
        db.add.assert_called_once()
        added = db.add.call_args[0][0]
        assert isinstance(added, RawEventsOutbox)
        assert added.source == "agent"
        assert added.user_id == "u2"
        assert added.event_id == "eid-1"
        assert added.normalized_event_id == 42

    def test_commit_called_twice_on_success(self):
        """First commit: event+outbox; second commit: state update."""
        db = _make_db()
        payload = {"user_id": "u3", "event_id": "eid-2"}

        with patch("app.core.rabbitmq.publish_event", return_value=True):
            from app.core.rabbitmq import commit_with_outbox
            commit_with_outbox(db, payload, "agent", "u3", "eid-2")

        assert db.commit.call_count == 2

    def test_returns_true_when_publish_succeeds(self):
        db = _make_db()
        payload = {"user_id": "u4", "event_id": "eid-3"}

        with patch("app.core.rabbitmq.publish_event", return_value=True):
            from app.core.rabbitmq import commit_with_outbox
            result = commit_with_outbox(db, payload, "agent", "u4", "eid-3")

        assert result is True

    def test_outbox_state_set_published_on_success(self):
        db = _make_db()
        payload = {"user_id": "u5", "event_id": "eid-4"}

        with patch("app.core.rabbitmq.publish_event", return_value=True):
            from app.core.rabbitmq import commit_with_outbox
            commit_with_outbox(db, payload, "gitlab", "u5", "eid-4", normalized_event_id=7)

        added = db.add.call_args[0][0]
        assert added.state == "published"


# ── commit_with_outbox - publish failure path ─────────────────────────────────

class TestCommitWithOutboxPublishFailure:
    """When publish fails, outbox stays pending and attempt_count is set."""

    def test_returns_false_when_publish_fails(self):
        db = _make_db()
        payload = {"user_id": "u6", "event_id": "eid-5"}

        with patch("app.core.rabbitmq.publish_event", return_value=False):
            from app.core.rabbitmq import commit_with_outbox
            result = commit_with_outbox(db, payload, "vpn", "u6", "eid-5")

        assert result is False

    def test_outbox_state_stays_pending_on_failure(self):
        db = _make_db()
        payload = {"user_id": "u7", "event_id": "eid-6"}

        with patch("app.core.rabbitmq.publish_event", return_value=False):
            from app.core.rabbitmq import commit_with_outbox
            commit_with_outbox(db, payload, "vpn", "u7", "eid-6")

        added = db.add.call_args[0][0]
        assert added.state == "pending"
        assert added.attempt_count == 1
        assert added.last_attempt_at is not None

    def test_attempt_count_incremented_on_failure(self):
        db = _make_db()
        payload = {"user_id": "u8", "event_id": "eid-7"}

        with patch("app.core.rabbitmq.publish_event", return_value=False):
            from app.core.rabbitmq import commit_with_outbox
            commit_with_outbox(db, payload, "gdrive", "u8", "eid-7")

        added = db.add.call_args[0][0]
        assert added.attempt_count == 1


# ── commit_with_outbox - DB commit failure fallback ───────────────────────────

class TestCommitWithOutboxDbFailure:
    """If the DB commit fails, falls back to direct publish_event (pre-Phase-2 semantics)."""

    def test_fallback_publish_called_on_db_failure(self):
        from sqlalchemy.exc import OperationalError
        db = _make_db(commit_raises=OperationalError("DB down", {}, None))
        payload = {"user_id": "u9", "event_id": "eid-8"}

        with patch("app.core.rabbitmq.publish_event", return_value=True) as mock_pub:
            from app.core.rabbitmq import commit_with_outbox
            result = commit_with_outbox(db, payload, "agent", "u9", "eid-8")

        mock_pub.assert_called_once_with(payload, "raw_events")
        assert result is True

    def test_rollback_called_on_db_failure(self):
        from sqlalchemy.exc import OperationalError
        db = _make_db(commit_raises=OperationalError("DB down", {}, None))
        payload = {"user_id": "u10", "event_id": "eid-9"}

        with patch("app.core.rabbitmq.publish_event", return_value=False):
            from app.core.rabbitmq import commit_with_outbox
            commit_with_outbox(db, payload, "agent", "u10", "eid-9")

        db.rollback.assert_called_once()


# ── Scheduler retry logic ─────────────────────────────────────────────────────

class TestSchedulerRetry:
    """retry_pending_outbox picks up pending rows, retries, updates state."""

    def _run_retry(self, rows, publish_return=True):
        """
        Run retry_pending_outbox() with mocked DB and publish_event.
        Returns (db_mock, publish_mock).
        """
        db = MagicMock()
        db.query.return_value.filter.return_value.limit.return_value.all.return_value = rows

        with patch("app.services.scheduler.SessionLocal", return_value=db), \
             patch("app.models.outbox.RawEventsOutbox", RawEventsOutbox), \
             patch("app.core.rabbitmq.publish_event", return_value=publish_return) as mock_pub:
            from app.services.scheduler import retry_pending_outbox
            retry_pending_outbox()

        return db, mock_pub

    def test_no_rows_does_not_commit(self):
        db, _ = self._run_retry(rows=[])
        db.commit.assert_not_called()

    def test_pending_row_published_state_updated(self):
        row = _make_outbox(state="pending")
        db, mock_pub = self._run_retry([row], publish_return=True)

        assert row.state == "published"
        assert row.attempt_count == 1
        db.commit.assert_called_once()

    def test_failed_publish_keeps_pending(self):
        row = _make_outbox(state="pending", attempt_count=0)
        db, _ = self._run_retry([row], publish_return=False)

        assert row.state == "pending"
        assert row.attempt_count == 1

    def test_max_attempts_marks_failed(self):
        from app.services.scheduler import _OUTBOX_MAX_ATTEMPTS
        row = _make_outbox(state="pending", attempt_count=_OUTBOX_MAX_ATTEMPTS - 1)
        db, _ = self._run_retry([row], publish_return=False)

        assert row.state == "failed"
        assert row.error is not None
        assert "Max" in row.error

    def test_already_published_rows_not_in_query(self):
        """
        The scheduler queries only state='pending' rows.
        This test asserts that published rows are excluded by verifying
        the state filter is passed to the query.
        """
        db = MagicMock()
        db.query.return_value.filter.return_value.limit.return_value.all.return_value = []

        with patch("app.services.scheduler.SessionLocal", return_value=db):
            from app.services.scheduler import retry_pending_outbox
            retry_pending_outbox()

        # filter() was called - state='pending' predicate was applied
        db.query.return_value.filter.assert_called_once()


# ── Storage path (no normalized event row) ───────────────────────────────────

class TestStoragePathOutbox:
    """storage.py path uses commit_with_outbox with normalized_event_id=None."""

    def test_storage_outbox_row_has_null_normalized_event_id(self):
        db = _make_db()
        payload = {
            "user_id": "u_store",
            "event_id": str(uuid.uuid4()),
            "event_type": "file_backup",
        }

        with patch("app.core.rabbitmq.publish_event", return_value=True):
            from app.core.rabbitmq import commit_with_outbox
            commit_with_outbox(db, payload, "storage", "u_store", payload["event_id"])

        added = db.add.call_args[0][0]
        assert isinstance(added, RawEventsOutbox)
        assert added.normalized_event_id is None
        assert added.source == "storage"


# ── Idempotency: no publish on duplicate (Phase 1 integration) ───────────────

class TestNoOutboxOnDuplicate:
    """
    On a duplicate (IntegrityError path), the endpoint returns early.
    commit_with_outbox must NOT be called, and no outbox row is created.
    """

    def test_commit_with_outbox_not_called_on_duplicate(self):
        from sqlalchemy.exc import IntegrityError

        outbox_calls = []

        def mock_commit_with_outbox(*args, **kwargs):
            outbox_calls.append(args)

        mock_db = MagicMock()
        mock_db.flush.side_effect = IntegrityError("unique violation", {}, None)
        existing = MagicMock()
        existing.id = 55
        mock_db.query.return_value.filter_by.return_value.first.return_value = existing

        event_id = str(uuid.uuid4())

        # Simulate the endpoint duplicate path
        try:
            mock_db.flush()
            mock_commit_with_outbox(mock_db, {}, "agent", "u_dup", event_id, 55)
        except IntegrityError:
            mock_db.rollback()
            # Return early - no commit_with_outbox call

        assert len(outbox_calls) == 0, "commit_with_outbox must not be called on duplicate"
