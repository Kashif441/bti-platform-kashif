"""
Migration 009: alerts + alert_channel_log tables
"""
from alembic import op
import sqlalchemy as sa

revision    = "009"
down_revision = "008"    # ← 008 is set correctly
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "alerts",
        sa.Column("id",          sa.Integer(), nullable=False),
        sa.Column("user_id",     sa.String(),  nullable=False),
        sa.Column("incident_id", sa.Integer(), nullable=True),
        sa.Column("signal_a",    sa.Float(),   nullable=False),
        sa.Column("risk_band",   sa.String(),  nullable=False),
        sa.Column("message",     sa.Text(),    nullable=True),
        sa.Column("status",      sa.Enum("pending","sent","failed", name="alertstatus"),
                  nullable=False, server_default="pending"),
        sa.Column("created_at",  sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.Column("resolved_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alerts_user_id", "alerts", ["user_id"])

    op.create_table(
        "alert_channel_log",
        sa.Column("id",            sa.Integer(), nullable=False),
        sa.Column("alert_id",      sa.Integer(), nullable=False),
        sa.Column("channel",       sa.Enum("email","slack","dashboard", name="alertchannel"),
                  nullable=False),
        sa.Column("recipient",     sa.String(),  nullable=True),
        sa.Column("success",       sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("error_message", sa.Text(),    nullable=True),
        sa.Column("attempted_at",  sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.ForeignKeyConstraint(["alert_id"], ["alerts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alert_channel_log_alert_id", "alert_channel_log", ["alert_id"])


def downgrade() -> None:
    op.drop_table("alert_channel_log")
    op.drop_table("alerts")
    op.execute("DROP TYPE IF EXISTS alertstatus")
    op.execute("DROP TYPE IF EXISTS alertchannel")