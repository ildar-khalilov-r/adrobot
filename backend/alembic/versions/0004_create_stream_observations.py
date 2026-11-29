"""Persist the latest observation for each offer stream.

Revision ID: 0004
Revises: 0003
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create observations and seed them from the latest timestamp of each existing stream."""
    op.create_table(
        "stream_observations",
        sa.Column("stream_id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("stream_id"),
    )
    op.execute(
        "INSERT INTO stream_observations (stream_id, observed_at) "
        "SELECT stream_id, MAX(seen_at) FROM stream_seen_offers GROUP BY stream_id"
    )


def downgrade() -> None:
    """Drop the observations table and retain the original offer membership timestamps."""
    op.drop_table("stream_observations")
