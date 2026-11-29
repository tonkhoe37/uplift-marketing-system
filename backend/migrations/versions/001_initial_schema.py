"""Initial backend persistence schema.

Revision ID: 001_initial_schema
Revises:
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "batches",
        sa.Column("batch_id", sa.String(32), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("feature_schema_version", sa.String(255), nullable=False),
        sa.Column("total_customers", sa.Integer(), nullable=False),
        sa.Column("eligible_customers", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "campaigns",
        sa.Column("campaign_id", sa.String(32), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("treatment_id", sa.String(255), nullable=False),
        sa.Column("budget", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "batch_customers",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("batch_id", sa.String(32), sa.ForeignKey("batches.batch_id"), nullable=False),
        sa.Column("customer_id", sa.String(128), nullable=False),
        sa.Column("eligible", sa.Boolean(), nullable=False),
        sa.Column("features", JSONB(), nullable=False),
        sa.Column("input_order", sa.Integer(), nullable=False),
        sa.UniqueConstraint("batch_id", "customer_id"),
        sa.UniqueConstraint("batch_id", "input_order"),
    )
    op.create_index("ix_batch_customers_batch_id", "batch_customers", ["batch_id"])
    op.create_table(
        "allocations",
        sa.Column("allocation_id", sa.String(32), primary_key=True),
        sa.Column("campaign_id", sa.String(32), sa.ForeignKey("campaigns.campaign_id"), nullable=False),
        sa.Column("batch_id", sa.String(32), sa.ForeignKey("batches.batch_id"), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True)),
        sa.Column("method", sa.String(16), nullable=False),
        sa.Column("variant", sa.String(32)),
        sa.Column("seed", sa.Integer(), nullable=False),
        sa.Column("model_version", sa.String(255), nullable=False),
        sa.Column("feature_schema_version", sa.String(255), nullable=False),
        sa.Column("score_type", sa.String(64), nullable=False),
        sa.Column("mock_model", sa.Boolean(), nullable=False),
        sa.Column("budget", JSONB(), nullable=False),
        sa.Column("k_effective", sa.Integer(), nullable=False),
        sa.Column("total_customers", sa.Integer(), nullable=False),
        sa.Column("eligible_customers", sa.Integer(), nullable=False),
        sa.Column("selected_count", sa.Integer(), nullable=False),
        sa.Column("stats", JSONB(), nullable=False),
    )
    op.create_index("ix_allocations_campaign_id", "allocations", ["campaign_id"])
    op.create_index("ix_allocations_batch_id", "allocations", ["batch_id"])
    op.create_table(
        "allocation_results",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("allocation_id", sa.String(32), sa.ForeignKey("allocations.allocation_id"), nullable=False),
        sa.Column("customer_id", sa.String(128), nullable=False),
        sa.Column("input_order", sa.Integer(), nullable=False),
        sa.Column("eligible", sa.Boolean(), nullable=False),
        sa.Column("score", sa.Float(precision=53)),
        sa.Column("p_treated", sa.Float(precision=53)),
        sa.Column("p_control", sa.Float(precision=53)),
        sa.Column("rank", sa.Integer()),
        sa.Column("selected", sa.Boolean(), nullable=False),
        sa.Column("reason", sa.String(32), nullable=False),
        sa.UniqueConstraint("allocation_id", "customer_id"),
        sa.UniqueConstraint("allocation_id", "input_order"),
    )
    op.create_index("ix_allocation_results_allocation_id", "allocation_results", ["allocation_id"])


def downgrade() -> None:
    op.drop_table("allocation_results")
    op.drop_table("allocations")
    op.drop_table("batch_customers")
    op.drop_table("campaigns")
    op.drop_table("batches")
