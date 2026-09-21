"""
Migration 008: anomaly_scores table
"""
from alembic import op
import sqlalchemy as sa

revision = '008'
down_revision = 'c2f1b809d6ae'   # Revision ID of migration 007
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'anomaly_scores',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.String(), nullable=False),
        sa.Column('if_score', sa.Float(), nullable=False),
        sa.Column('lstm_score', sa.Float(), nullable=False),
        sa.Column('signal_a', sa.Float(), nullable=False),
        sa.Column('feature_snapshot', sa.JSON(), nullable=True),
        sa.Column('scored_at', sa.DateTime(), server_default=sa.text('NOW()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_anomaly_scores_user_id', 'anomaly_scores', ['user_id'])
    op.create_index('ix_anomaly_scores_scored_at', 'anomaly_scores', ['scored_at'])


def downgrade() -> None:
    op.drop_index('ix_anomaly_scores_scored_at', table_name='anomaly_scores')
    op.drop_index('ix_anomaly_scores_user_id', table_name='anomaly_scores')
    op.drop_table('anomaly_scores')
