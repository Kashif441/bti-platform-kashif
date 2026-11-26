"""026 — transactional outbox for raw_events publishing (IDEM-01 Phase 2)

Revision ID: 026
Revises: 025
Create Date: 2026-11-23

Creates the raw_events_outbox table that records each AMQP publish attempt
so failed publishes can be retried by the scheduler rather than lost silently.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "026"
down_revision = "025"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "raw_events_outbox",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("normalized_event_id", sa.Integer(), nullable=True),
        sa.Column("source", sa.String(50), nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("event_id", sa.String(), nullable=True),
        sa.Column("payload", JSONB(), nullable=False),
        sa.Column("queue_name", sa.String(100), nullable=False, server_default="raw_events"),
        sa.Column("state", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_attempt_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("error", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["normalized_event_id"],
            ["normalized_events.id"],
            ondelete="CASCADE",
        ),
    )
    op.create_index("ix_raw_events_outbox_normalized_event_id", "raw_events_outbox", ["normalized_event_id"])
    op.create_index("ix_raw_events_outbox_state", "raw_events_outbox", ["state"])
    op.create_index("ix_raw_events_outbox_created_at", "raw_events_outbox", ["created_at"])


def downgrade():
    op.drop_index("ix_raw_events_outbox_created_at", table_name="raw_events_outbox")
    op.drop_index("ix_raw_events_outbox_state", table_name="raw_events_outbox")
    op.drop_index("ix_raw_events_outbox_normalized_event_id", table_name="raw_events_outbox")
    op.drop_table("raw_events_outbox")
