"""013 audit_log hardening (M7): JSONB detail, text entity_id, DB-level immutability

Revision ID: 013
Revises: 012
Create Date: 2026-09-19

audit_log was created in 002. This migration:
  * converts detail JSON -> JSONB and entity_id INTEGER -> VARCHAR(64)
  * REVOKEs UPDATE/DELETE/TRUNCATE from PUBLIC and from the app role
  * installs a BEFORE UPDATE/DELETE/TRUNCATE trigger that raises an exception.
    REVOKE alone does not stop a superuser (the docker-compose POSTGRES_USER is one),
    the trigger does, so the table is immutable for every role.

Renumbered from 011 -> 013 and re-chained onto 012 (was: -> 010) because
011_event_explanations.py / 012_analyst_feedback.py claimed those numbers first
on main. Purely a rename + down_revision change; no SQL below was altered.
"""
from alembic import op

revision = "013"
down_revision = "012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE audit_log ALTER COLUMN detail TYPE JSONB USING detail::jsonb")
    op.execute("ALTER TABLE audit_log ALTER COLUMN entity_id TYPE VARCHAR(64) USING entity_id::text")
    op.execute("ALTER TABLE audit_log ALTER COLUMN created_at SET NOT NULL")
    op.execute("CREATE INDEX IF NOT EXISTS ix_audit_log_entity_type ON audit_log (entity_type)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_audit_log_entity_id ON audit_log (entity_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_audit_log_created_at ON audit_log (created_at)")

    # Privilege level
    op.execute("REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM PUBLIC;")
    op.execute(
        "DO $$ BEGIN "
        "  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'bti_app') THEN "
        "    REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM bti_app; "
        "  END IF; "
        "END $$;"
    )

    # Trigger level (applies to superusers as well)
    op.execute(
        """
        CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'audit_log is insert-only: % is not permitted', TG_OP
                USING ERRCODE = 'insufficient_privilege';
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    op.execute("DROP TRIGGER IF EXISTS audit_log_no_update_delete ON audit_log")
    op.execute(
        "CREATE TRIGGER audit_log_no_update_delete BEFORE UPDATE OR DELETE ON audit_log "
        "FOR EACH ROW EXECUTE FUNCTION audit_log_immutable()"
    )
    op.execute("DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log")
    op.execute(
        "CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log "
        "FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable()"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log")
    op.execute("DROP TRIGGER IF EXISTS audit_log_no_update_delete ON audit_log")
    op.execute("DROP FUNCTION IF EXISTS audit_log_immutable()")
    op.execute("GRANT UPDATE, DELETE, TRUNCATE ON audit_log TO PUBLIC")
    op.execute("DROP INDEX IF EXISTS ix_audit_log_created_at")
    op.execute("DROP INDEX IF EXISTS ix_audit_log_entity_id")
    op.execute("DROP INDEX IF EXISTS ix_audit_log_entity_type")
    op.execute("ALTER TABLE audit_log ALTER COLUMN entity_id TYPE INTEGER USING (CASE WHEN entity_id ~ '^[0-9]+$' THEN entity_id::integer END)")
    op.execute("ALTER TABLE audit_log ALTER COLUMN detail TYPE JSON USING detail::json")
