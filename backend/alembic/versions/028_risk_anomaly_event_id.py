"""028 — Add event_id to risk_scores and anomaly_scores (Phase 3 pipeline idempotency)

Revision ID: 028
Revises: 027
Create Date: 2026-11-23

Adds a nullable, unique event_id column to risk_scores and anomaly_scores so that
stale workers racing to commit pipeline side-effects for the same event cannot
produce duplicate rows. The column is nullable to preserve existing rows.

Business rule: each event_id produces exactly one RiskScore and at most one
AnomalyScore. Duplicate inserts (same event_id) must be detected and the existing
row reused by the pipeline worker's IntegrityError guard.

Do not apply to the live bti database without backup verification.
"""
from alembic import op
import sqlalchemy as sa

revision = "028"
down_revision = "027"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "risk_scores",
        sa.Column("event_id", sa.String(), nullable=True),
    )
    op.create_index(
        "ix_risk_scores_event_id",
        "risk_scores",
        ["event_id"],
        unique=True,
        postgresql_where=sa.text("event_id IS NOT NULL"),
    )

    op.add_column(
        "anomaly_scores",
        sa.Column("event_id", sa.String(), nullable=True),
    )
    op.create_index(
        "ix_anomaly_scores_event_id",
        "anomaly_scores",
        ["event_id"],
        unique=True,
        postgresql_where=sa.text("event_id IS NOT NULL"),
    )


def downgrade():
    op.drop_index("ix_anomaly_scores_event_id", table_name="anomaly_scores")
    op.drop_column("anomaly_scores", "event_id")
    op.drop_index("ix_risk_scores_event_id", table_name="risk_scores")
    op.drop_column("risk_scores", "event_id")
