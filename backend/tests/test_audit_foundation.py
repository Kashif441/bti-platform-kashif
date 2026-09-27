"""M7 foundation: write_audit() behaviour + DB-level immutability."""
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.models.audit import AuditLog
from app.services.audit_service import get_audit_record, write_audit


def test_write_audit_inserts_and_returns_record(db_session):
    rec = write_audit(db_session, "system:test", "flagged", "user", 45, {"risk_score": 0.96})
    assert rec.id is not None
    assert rec.actor == "system:test"
    assert rec.action == "flagged"
    assert rec.entity_type == "user"
    assert rec.entity_id == "45"          # ids are stored as text
    assert rec.detail == {"risk_score": 0.96}
    assert rec.created_at is not None


def test_write_audit_persists_row(db_session):
    rec = write_audit(db_session, "user:a@b.c", "acknowledged", "alert", "abc-1", {"note": "ok"})
    db_session.expire_all()
    stored = db_session.get(AuditLog, rec.id)
    assert stored is not None and stored.entity_id == "abc-1"
    assert get_audit_record(db_session, rec.id).id == rec.id


def test_write_audit_defaults(db_session):
    rec = write_audit(db_session, "system:test", "ping", "system")
    assert rec.entity_id is None
    assert rec.detail == {}


def test_write_audit_is_append_only(db_session):
    write_audit(db_session, "system:test", "a", "x", 1)
    write_audit(db_session, "system:test", "b", "x", 2)
    assert db_session.query(AuditLog).count() == 2


def test_audit_service_exposes_no_mutation_helpers():
    from app.services import audit_service
    for forbidden in ("update_audit", "delete_audit", "remove_audit", "edit_audit"):
        assert not hasattr(audit_service, forbidden)


# ── Database-level immutability (needs migrated PostgreSQL) ───────────────────
@pytest.mark.postgres
def test_pg_update_is_rejected(pg_session):
    rec = write_audit(pg_session, "system:test", "original", "incident", 5)
    with pytest.raises(DBAPIError):
        pg_session.execute(text("UPDATE audit_log SET action = 'tampered' WHERE id = :i"), {"i": rec.id})
    pg_session.rollback()


@pytest.mark.postgres
def test_pg_delete_is_rejected(pg_session):
    rec = write_audit(pg_session, "system:test", "to_delete", "user", 99)
    with pytest.raises(DBAPIError):
        pg_session.execute(text("DELETE FROM audit_log WHERE id = :i"), {"i": rec.id})
    pg_session.rollback()


@pytest.mark.postgres
def test_pg_truncate_is_rejected(pg_session):
    with pytest.raises(DBAPIError):
        pg_session.execute(text("TRUNCATE audit_log"))
    pg_session.rollback()
