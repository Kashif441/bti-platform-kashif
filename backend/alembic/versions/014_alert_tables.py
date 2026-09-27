"""014 alerts + alert_channel_log (M6 Smart Alert Hub)

Revision ID: 014
Revises: 013
Create Date: 2026-09-19

Renumbered from 012 -> 014 (was chained onto local 011, now onto 013) because
011/012 were already taken by 011_event_explanations.py / 012_analyst_feedback.py
on main. Purely a rename + down_revision change; no SQL below was altered.
"""
from alembic import op
import sqlalchemy as sa

revision = "014"
down_revision = "013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "alerts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("incident_case_id", sa.Integer(), nullable=True),
        sa.Column("risk_score_id", sa.Integer(), nullable=False),
        sa.Column("channel", sa.String(16), nullable=False, server_default="email"),
        sa.Column("sent_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("acknowledged_by", sa.Integer(), nullable=True),
        sa.Column("user_id", sa.String(64), nullable=False),
        sa.Column("department", sa.String(100), nullable=True),
        sa.Column("risk_percent", sa.Float(), nullable=False),
        sa.Column("probability_p", sa.Float(), nullable=True),
        sa.Column("severity", sa.String(16), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=True),
        sa.Column("shap_values", sa.JSON(), nullable=True),
        sa.Column("acknowledgment_note", sa.Text(), nullable=True),
        sa.Column("slack_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("escalated_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["incident_case_id"], ["incident_cases.id"]),
        sa.ForeignKeyConstraint(["risk_score_id"], ["risk_scores.id"]),
        sa.ForeignKeyConstraint(["acknowledged_by"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alerts_id", "alerts", ["id"])
    op.create_index("ix_alerts_risk_score_id", "alerts", ["risk_score_id"])
    op.create_index("ix_alerts_sent_at", "alerts", ["sent_at"])
    op.create_index("ix_alerts_user_id", "alerts", ["user_id"])
    op.create_index("ix_alerts_department", "alerts", ["department"])

    op.create_table(
        "alert_channel_log",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("alert_id", sa.Integer(), nullable=False),
        sa.Column("channel", sa.String(16), nullable=False),
        sa.Column("trigger", sa.String(24), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("recipient", sa.String(255), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["alert_id"], ["alerts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alert_channel_log_id", "alert_channel_log", ["id"])
    op.create_index("ix_alert_channel_log_alert_id", "alert_channel_log", ["alert_id"])


def downgrade() -> None:
    op.drop_index("ix_alert_channel_log_alert_id", table_name="alert_channel_log")
    op.drop_index("ix_alert_channel_log_id", table_name="alert_channel_log")
    op.drop_table("alert_channel_log")
    op.drop_index("ix_alerts_department", table_name="alerts")
    op.drop_index("ix_alerts_user_id", table_name="alerts")
    op.drop_index("ix_alerts_sent_at", table_name="alerts")
    op.drop_index("ix_alerts_risk_score_id", table_name="alerts")
    op.drop_index("ix_alerts_id", table_name="alerts")
    op.drop_table("alerts")
