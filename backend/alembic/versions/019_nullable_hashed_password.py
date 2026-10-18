"""Make hashed_password nullable for invite flow

Revision ID: 019_nullable_hashed_password
Revises: 018_remove_hod_from_enum
Create Date: 2026-10-11
"""
from alembic import op
import sqlalchemy as sa

revision = '019_nullable_hashed_password'
down_revision = '018_remove_hod_from_enum'
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column('users', 'hashed_password', nullable=True)


def downgrade():
    op.alter_column('users', 'hashed_password', nullable=False)
