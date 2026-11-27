"""Create stream_seen_offers and add removed_offers.origin and pinned_share.

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-27 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "stream_seen_offers",
        sa.Column("stream_id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("offer_id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("stream_id", "offer_id"),
    )
    with op.batch_alter_table("removed_offers") as batch:
        batch.add_column(sa.Column("origin", sa.String(), server_default="editor", nullable=False))
        batch.create_check_constraint("ck_removed_offer_origin", "origin IN ('editor', 'keitaro')")
        batch.add_column(sa.Column("pinned_share", sa.Integer(), nullable=True))
        batch.create_check_constraint(
            "ck_removed_offer_pinned_share_range", "pinned_share BETWEEN 0 AND 100"
        )


def downgrade() -> None:
    with op.batch_alter_table("removed_offers") as batch:
        batch.drop_constraint("ck_removed_offer_pinned_share_range", type_="check")
        batch.drop_column("pinned_share")
        batch.drop_constraint("ck_removed_offer_origin", type_="check")
        batch.drop_column("origin")
    op.drop_table("stream_seen_offers")
