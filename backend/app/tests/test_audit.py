import pytest
from sqlalchemy.exc import ProgrammingError
from app.services.audit_service import write_audit

def test_write_audit_inserts_record(db_session):
    """write_audit() should successfully insert an audit record."""
    record = write_audit(
        db=db_session,
        actor="system:test",
        action="test_action",
        entity_type="user",
        entity_id=1,
        detail={"test": True}
    )
    assert record.id is not None
    assert record.actor == "system:test"
    assert record.action == "test_action"
    assert record.detail == {"test": True}

def test_audit_log_rejects_delete(db_session):
    """
    The audit_log table should reject DELETE operations at the DB level.
    This test verifies the REVOKE DELETE migration was applied.
    """
    record = write_audit(
        db=db_session,
        actor="system:test",
        action="to_be_deleted",
        entity_type="user",
        entity_id=99,
    )
    record_id = record.id

    # Attempt raw DELETE — this should raise a database error
    with pytest.raises(Exception):  # ProgrammingError or OperationalError
        db_session.execute(
            f"DELETE FROM audit_log WHERE id = {record_id}"
        )
        db_session.commit()

def test_audit_log_rejects_update(db_session):
    """
    The audit_log table should reject UPDATE operations at the DB level.
    """
    record = write_audit(
        db=db_session,
        actor="system:test",
        action="original_action",
        entity_type="incident",
        entity_id=5,
    )

    with pytest.raises(Exception):
        db_session.execute(
            f"UPDATE audit_log SET action = 'tampered' WHERE id = {record.id}"
        )
        db_session.commit()
