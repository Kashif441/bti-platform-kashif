"""017 merge heads: a1b2c3d4e5f6 + 016_security_improvements

Revision ID: 017_merge_heads
Revises: 016_security_improvements, a1b2c3d4e5f6
Create Date: 2026-10-10
"""
from alembic import op

revision = '017_merge_heads'
down_revision = ('016_security_improvements', 'a1b2c3d4e5f6')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
