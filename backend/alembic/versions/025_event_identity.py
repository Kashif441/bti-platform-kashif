"""025 - event identity: partial unique index for idempotent event processing

Revision ID: 025
Revises: 024
Create Date: 2026-11-23

Adds a partial unique index on normalized_events(source, user_id, event_id)
WHERE event_id IS NOT NULL.  Both source and event_id columns already exist
in the database (added by migrations 004 and 022 respectively); this migration
only adds the uniqueness constraint needed for IDEM-01 deduplication.
"""
from alembic import op

revision = "025"
down_revision = "024"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS ix_norm_events_identity
        ON normalized_events (source, user_id, event_id)
        WHERE event_id IS NOT NULL
    """)


def downgrade():
    op.execute("DROP INDEX IF EXISTS ix_norm_events_identity")
