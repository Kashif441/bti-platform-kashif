"""kashif core tables

Revision ID: 999_kashif_core
Revises: 002
Create Date: 2026-09-20 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = '999_kashif_core'
down_revision = '002' # This assumes 002 exists and we are branching from there. Let's make it the parent of 010. Wait, this might get tricky with alembic history.
branch_labels = None
depends_on = None

def upgrade() -> None:
    # Asset Registry
    op.create_table('asset_registry',
        sa.Column('id', sa.Integer(), nullable=False, primary_key=True),
        sa.Column('resource_identifier', sa.String(length=500), nullable=False, unique=True),
        sa.Column('resource_type', sa.String(length=50), nullable=False),
        sa.Column('sensitivity_tier', sa.Integer(), nullable=False),
        sa.Column('d_score', sa.Float(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('created_by', sa.Integer(), sa.ForeignKey('users.id'), nullable=True)
    )

    # Raw Events
    op.create_table('raw_events',
        sa.Column('id', sa.BigInteger(), nullable=False, primary_key=True),
        sa.Column('source', sa.String(length=50), nullable=False),
        sa.Column('payload', postgresql.JSONB(), nullable=False),
        sa.Column('received_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False)
    )

    # Normalized Events
    op.create_table('normalized_events',
        sa.Column('id', sa.BigInteger(), nullable=False, primary_key=True),
        sa.Column('raw_event_id', sa.BigInteger(), sa.ForeignKey('raw_events.id', ondelete='SET NULL'), nullable=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('event_type', sa.String(length=100), nullable=False),
        sa.Column('resource_identifier', sa.String(length=500), nullable=True),
        sa.Column('asset_tier', sa.Integer(), server_default='3', nullable=False),
        sa.Column('event_time', sa.DateTime(timezone=True), nullable=False),
        sa.Column('metadata', postgresql.JSONB(), nullable=True)
    )
    
    # TimescaleDB hypertable
    op.execute("SELECT create_hypertable('normalized_events', 'event_time', if_not_exists => TRUE);")

    # User Baselines
    op.create_table('user_baselines',
        sa.Column('id', sa.Integer(), nullable=False, primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('department', sa.String(length=64), nullable=True),
        sa.Column('history_days', sa.Integer(), server_default='0', nullable=True),
        sa.Column('baseline_dimensions', postgresql.JSONB(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True)
    )

def downgrade() -> None:
    op.drop_table('user_baselines')
    op.drop_table('normalized_events')
    op.drop_table('raw_events')
    op.drop_table('asset_registry')
