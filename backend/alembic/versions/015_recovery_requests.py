"""015 - add recovery_requests table

Revision ID: 015_recovery_requests
Revises: 014_asset_registry_and_users_fix
Create Date: 2026-09-25
"""
from alembic import op
import sqlalchemy as sa

revision = '015_recovery_requests'
down_revision = '014'
branch_labels = None
depends_on = None


def upgrade():
    # Add employee value to userrole enum if not present
    op.execute("ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'employee'")

    op.create_table(
        'recovery_requests',
        sa.Column('id',          sa.Integer(),     primary_key=True, index=True),
        sa.Column('user_id',     sa.String(64),    nullable=False, index=True),
        sa.Column('file_name',   sa.String(512),   nullable=False),
        sa.Column('s3_key',      sa.String(1024),  nullable=False),
        sa.Column('reason',      sa.Text(),        nullable=True),
        sa.Column('status',      sa.Enum('pending', 'approved', 'rejected', name='recoverystatus', create_type=True), nullable=False, server_default='pending'),
        sa.Column('reviewed_by', sa.String(64),    nullable=True),
        sa.Column('review_note', sa.Text(),        nullable=True),
        sa.Column('created_at',  sa.DateTime(),    nullable=False, server_default=sa.func.now()),
        sa.Column('reviewed_at', sa.DateTime(),    nullable=True),
    )


def downgrade():
    op.drop_table('recovery_requests')
