"""Reconcile normalized_events schema

Adds five columns that were previously added manually to the live database
(outside Alembic) to the migration history, and creates three indexes
declared in the SQLAlchemy model that were never applied by any prior migration.

Upgrade (existing database): ADD COLUMN IF NOT EXISTS is a no-op for all five
columns; three missing indexes are created. Zero rows are modified.

Upgrade (fresh database): all five columns are created with the same types,
nullability, and defaults as observed in the live database; three indexes
are created. This makes alembic upgrade head sufficient for new deployments.

DOWNGRADE WARNING: Downgrading this migration on an existing database
containing event records is DESTRUCTIVE. The five columns dropped by
downgrade may contain data (action_type, resource_accessed, and
bytes_transferred are populated in the live database). Do not run
alembic downgrade on the live database without a full backup.

Revision ID: 022
Revises: 021
Create Date: 2026-11-18
"""
from alembic import op
from sqlalchemy import text

revision = '022'
down_revision = '021'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Add five columns conditionally. ADD COLUMN IF NOT EXISTS silently skips
    # any column that already exists, preserving its type, nullability,
    # default, and all existing row data. PostgreSQL 9.6+ required (project
    # uses PostgreSQL 15).
    op.execute(text("""
        ALTER TABLE normalized_events
            ADD COLUMN IF NOT EXISTS event_id          VARCHAR,
            ADD COLUMN IF NOT EXISTS action_type       VARCHAR,
            ADD COLUMN IF NOT EXISTS resource_accessed VARCHAR,
            ADD COLUMN IF NOT EXISTS destination_ip    VARCHAR,
            ADD COLUMN IF NOT EXISTS bytes_transferred BIGINT DEFAULT 0
    """))

    # Create three indexes declared in the SQLAlchemy model that were never
    # applied by any migration. CREATE INDEX IF NOT EXISTS is a no-op when
    # the index already exists under the same name. PostgreSQL 9.5+ required.
    op.execute(text("""
        CREATE INDEX IF NOT EXISTS ix_normalized_events_user_id
            ON normalized_events (user_id)
    """))
    op.execute(text("""
        CREATE INDEX IF NOT EXISTS ix_normalized_events_timestamp
            ON normalized_events (timestamp)
    """))
    op.execute(text("""
        CREATE INDEX IF NOT EXISTS ix_normalized_events_event_id
            ON normalized_events (event_id)
    """))


def downgrade() -> None:
    # Drop indexes first. IF EXISTS is safe if they were never created
    # (e.g. on a database where upgrade was partially applied).
    op.execute(text("DROP INDEX IF EXISTS ix_normalized_events_user_id"))
    op.execute(text("DROP INDEX IF EXISTS ix_normalized_events_timestamp"))
    op.execute(text("DROP INDEX IF EXISTS ix_normalized_events_event_id"))

    # !! DESTRUCTIVE ON EXISTING DATA !!
    # Dropping these columns permanently destroys all stored values.
    # The live database has data in action_type, resource_accessed,
    # and bytes_transferred across all 2,058+ rows.
    # Only run downgrade on a fresh database that has never held real event data.
    op.execute(text("""
        ALTER TABLE normalized_events
            DROP COLUMN IF EXISTS event_id,
            DROP COLUMN IF EXISTS action_type,
            DROP COLUMN IF EXISTS resource_accessed,
            DROP COLUMN IF EXISTS destination_ip,
            DROP COLUMN IF EXISTS bytes_transferred
    """))
