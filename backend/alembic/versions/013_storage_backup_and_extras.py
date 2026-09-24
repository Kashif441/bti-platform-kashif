"""013_storage_backup_and_extras

Revision ID: 013
Revises: 012
Create Date: 2026-09-24

Adds: storage_backup_entries, storage_backup_log tables
      mitre_ttp_ids column on incident_cases
      probability_p, alpha, beta, gamma, delta columns on risk_scores
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '013'
down_revision = '012'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # storage_backup_entries — immutable evidence chain (M9)
    op.create_table(
        'storage_backup_entries',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.String(length=64), nullable=False),
        sa.Column('file_name', sa.String(length=255), nullable=False),
        sa.Column('s3_key', sa.String(length=512), nullable=False),
        sa.Column('department_id', sa.Integer(), nullable=True),
        sa.Column('size_bytes', sa.BigInteger(), nullable=True),
        sa.Column('action', sa.Enum('backup', 'access', 'failed_access', 'delete',
                                    name='storageaction'), nullable=False, server_default='backup'),
        sa.Column('content_type', sa.String(length=128), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_storage_backup_entries_user_id', 'storage_backup_entries', ['user_id'])
    op.create_index('ix_storage_backup_entries_created_at', 'storage_backup_entries', ['created_at'])

    # storage_backup_log — M8 event log
    op.create_table(
        'storage_backup_log',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('event_type', sa.String(length=64), nullable=False),
        sa.Column('bucket', sa.String(length=128), nullable=True),
        sa.Column('object_key', sa.String(length=512), nullable=True),
        sa.Column('size_bytes', sa.BigInteger(), nullable=True),
        sa.Column('actor', sa.String(length=64), nullable=True),
        sa.Column('status', sa.String(length=32), nullable=True),
        sa.Column('detail', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_storage_backup_log_actor', 'storage_backup_log', ['actor'])

    # Add mitre_ttp_ids to incident_cases
    op.add_column('incident_cases',
        sa.Column('mitre_ttp_ids', postgresql.ARRAY(sa.Text()), nullable=True)
    )

    # Add risk_score (display score 0-100) to alerts
    op.add_column('alerts', sa.Column('risk_score', sa.Float(), nullable=True))

    # Add ML weight snapshot columns to risk_scores
    op.add_column('risk_scores', sa.Column('probability_p', sa.Float(), nullable=True))
    op.add_column('risk_scores', sa.Column('alpha', sa.Float(), nullable=True))
    op.add_column('risk_scores', sa.Column('beta',  sa.Float(), nullable=True))
    op.add_column('risk_scores', sa.Column('gamma', sa.Float(), nullable=True))
    op.add_column('risk_scores', sa.Column('delta', sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column('alerts', 'risk_score')
    op.drop_column('risk_scores', 'delta')
    op.drop_column('risk_scores', 'gamma')
    op.drop_column('risk_scores', 'beta')
    op.drop_column('risk_scores', 'alpha')
    op.drop_column('risk_scores', 'probability_p')
    op.drop_column('incident_cases', 'mitre_ttp_ids')
    op.drop_index('ix_storage_backup_log_actor', table_name='storage_backup_log')
    op.drop_table('storage_backup_log')
    op.drop_index('ix_storage_backup_entries_created_at', table_name='storage_backup_entries')
    op.drop_index('ix_storage_backup_entries_user_id', table_name='storage_backup_entries')
    op.drop_table('storage_backup_entries')
    op.execute('DROP TYPE IF EXISTS storageaction')
