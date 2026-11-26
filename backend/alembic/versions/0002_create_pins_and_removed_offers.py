"""Create stream_offer_pins and removed_offers.

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-26 19:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "stream_offer_pins",
        sa.Column("stream_id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("offer_id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("share", sa.Integer(), nullable=False),
        sa.CheckConstraint("share BETWEEN 0 AND 100", name="ck_pin_share_range"),
        sa.PrimaryKeyConstraint("stream_id", "offer_id"),
    )
    op.create_table(
        "removed_offers",
        sa.Column("stream_id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("offer_id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("removed_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("stream_id", "offer_id"),
    )


def downgrade() -> None:
    op.drop_table("removed_offers")
    op.drop_table("stream_offer_pins")
