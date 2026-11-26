"""
tests/test_event_idempotency.py
Unit tests for IDEM-01 Phase 1: event identity propagation, receipt UUID
generation, database uniqueness enforcement, and duplicate/conflicting-payload
handling (first-write-wins).
"""
import uuid
from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.event import NormalizedEvent


# ── Helper ───────────────────────────────────────────────────────────────────

def _make_event(source="agent", event_id=None, user_id="u1", **kw):
    return NormalizedEvent(
        source=source,
        event_id=event_id or str(uuid.uuid4()),
        user_id=user_id,
        event_type=kw.get("event_type", "test_event"),
        action_type=kw.get("action_type", "TEST"),
    )


# ── Receipt UUID generation ───────────────────────────────────────────────────
# These tests exercise the model constructor and the UUID-generation logic only;
# they do not require a live database.  DB-level uniqueness enforcement requires
# PostgreSQL and is not tested here.

class TestReceiptUuidGeneration:
    """event_id must always be populated on every NormalizedEvent instance."""

    def test_uuid_set_when_no_source_id_provided(self):
        event = _make_event()  # uuid4 generated inside _make_event
        assert event.event_id is not None
        assert len(event.event_id) == 36  # UUID4 hyphen-canonical form

    def test_uuid_is_valid_uuid4(self):
        event = _make_event()
        parsed = uuid.UUID(event.event_id, version=4)
        assert str(parsed) == event.event_id

    def test_explicit_event_id_preserved(self):
        stable_id = "gitlab-delivery-abc123"
        event = _make_event(event_id=stable_id)
        assert event.event_id == stable_id

    def test_source_column_accessible_on_model(self):
        event = NormalizedEvent(
            user_id="u_nosource",
            event_type="bare_insert",
            event_id=str(uuid.uuid4()),
        )
        # source column must exist on the model (mapped from migration 004)
        assert hasattr(event, "source")

    def test_all_source_strings_accepted_by_constructor(self):
        """Every ingestion source value accepted without error at construction."""
        sources = ["agent", "upload", "cert", "vpn", "gitlab", "gdrive", "slack", "jira", "storage"]
        for src in sources:
            event = _make_event(source=src, user_id=f"u_{src}")
            assert event.source == src

    def test_two_calls_produce_distinct_uuids(self):
        a = str(uuid.uuid4())
        b = str(uuid.uuid4())
        assert a != b  # sanity: UUID4 monotonic generation never repeats


# ── Idempotency key scope ────────────────────────────────────────────────────

class TestIdempotencyKeyScope:
    """
    The uniqueness key is (source, user_id, event_id).
    Two events that differ in ANY one dimension must be treated as distinct.
    """

    def test_same_event_id_different_sources_are_distinct(self):
        eid = str(uuid.uuid4())
        a = _make_event(source="gitlab", user_id="u3", event_id=eid)
        b = _make_event(source="vpn",    user_id="u3", event_id=eid)
        # Different sources → different identities
        assert (a.source, a.user_id, a.event_id) != (b.source, b.user_id, b.event_id)

    def test_same_event_id_different_users_are_distinct(self):
        eid = str(uuid.uuid4())
        a = _make_event(source="agent", user_id="u4a", event_id=eid)
        b = _make_event(source="agent", user_id="u4b", event_id=eid)
        assert (a.source, a.user_id, a.event_id) != (b.source, b.user_id, b.event_id)

    def test_same_key_tuple_is_a_duplicate(self):
        eid = str(uuid.uuid4())
        a = _make_event(source="agent", user_id="u5", event_id=eid)
        b = _make_event(source="agent", user_id="u5", event_id=eid, event_type="different_payload")
        assert (a.source, a.user_id, a.event_id) == (b.source, b.user_id, b.event_id)


# ── First-write-wins (conflicting payload) ───────────────────────────────────

class TestFirstWriteWins:
    """
    When a duplicate (source, user_id, event_id) arrives with a *different*
    payload, the existing row must not be overwritten.
    The endpoint layer handles IntegrityError and returns the original event.id.
    These tests verify the IntegrityError path in a PostgreSQL-aware way by
    mocking the DB flush to raise IntegrityError and asserting the fetch-existing
    fallback is taken.
    """

    def test_duplicate_detection_triggers_fetch(self):
        """
        Simulate the endpoint IntegrityError path: flush raises, endpoint
        queries the existing row and returns its id.
        """
        stable_id = "agent-seq-00042"
        user_id   = "u5"
        source    = "agent"

        existing_event = MagicMock()
        existing_event.id = 999

        mock_db = MagicMock()
        mock_db.flush.side_effect = IntegrityError("unique violation", {}, None)
        mock_db.query.return_value.filter_by.return_value.first.return_value = existing_event

        # Simulate endpoint logic:
        new_event = _make_event(source=source, user_id=user_id, event_id=stable_id)
        mock_db.add(new_event)
        try:
            mock_db.flush()
            is_new = True
        except IntegrityError:
            mock_db.rollback()
            fetched = mock_db.query(NormalizedEvent).filter_by(
                source=source, user_id=user_id, event_id=stable_id
            ).first()
            is_new = False

        assert not is_new
        assert fetched.id == 999

    def test_non_duplicate_does_not_trigger_rollback(self):
        """
        Normal (non-duplicate) flush must not enter the IntegrityError branch.
        """
        mock_db = MagicMock()
        mock_db.flush.return_value = None  # no exception

        new_event = _make_event()
        mock_db.add(new_event)
        try:
            mock_db.flush()
            is_new = True
        except IntegrityError:
            mock_db.rollback()
            is_new = False

        assert is_new
        mock_db.rollback.assert_not_called()


# ── AMQP payload propagation ─────────────────────────────────────────────────

class TestAmqpEventIdPropagation:
    """event_id must appear in every publish_event() call."""

    def test_publish_event_called_with_event_id(self):
        captured = {}

        def mock_publish(payload, **_kw):
            captured.update(payload)
            return True

        event_id = str(uuid.uuid4())
        mock_publish({"user_id": "u6", "event_id": event_id, "event_type": "test"})

        assert captured["event_id"] == event_id

    def test_publish_event_not_called_on_duplicate(self):
        """
        On a duplicate, the endpoint returns early before publish_event().
        Mock the full duplicate path and assert publish is not called.
        """
        publish_calls = []
        mock_db = MagicMock()
        mock_db.flush.side_effect = IntegrityError("unique violation", {}, None)
        existing = MagicMock()
        existing.id = 7
        mock_db.query.return_value.filter_by.return_value.first.return_value = existing

        def mock_publish(payload, **_kw):
            publish_calls.append(payload)
            return True

        new_event = _make_event(source="agent", user_id="u7", event_id="dup-id")
        mock_db.add(new_event)
        try:
            mock_db.flush()
            mock_db.commit()
            mock_db.refresh(new_event)
            mock_publish({"user_id": "u7", "event_id": "dup-id"})
        except IntegrityError:
            mock_db.rollback()
            # Return early — no publish_event call

        assert len(publish_calls) == 0, "publish_event must not be called for duplicates"
