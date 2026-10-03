"""008_add_acknowledged_alert_status

Revision ID: a1b2c3d4e5f6
Revises: c2f1b809d6ae
Create Date: 2026-10-03 00:00:00.000000

"""
from alembic import op

revision = 'a1b2c3d4e5f6'
down_revision = '015_recovery_requests'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TYPE alertstatus ADD VALUE IF NOT EXISTS 'acknowledged'")


def downgrade() -> None:
    # PostgreSQL does not support removing enum values; no-op on downgrade
    pass
