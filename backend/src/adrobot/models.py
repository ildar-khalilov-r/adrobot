"""Persisted models: what Keitaro can't hold for us (`plans/plan.md` D2)."""

from datetime import datetime

from sqlalchemy import CheckConstraint
from sqlalchemy.orm import Mapped, mapped_column

from adrobot.db import Base, UTCDateTime


class CreatedCampaign(Base):
    """The Creator's record that it made a Keitaro campaign, and when."""

    __tablename__ = "created_campaigns"

    id: Mapped[int] = mapped_column(primary_key=True)
    keitaro_campaign_id: Mapped[int] = mapped_column(unique=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime())


class StreamOfferPin(Base):
    """A share the user fixed for one offer of one Keitaro stream (D8)."""

    __tablename__ = "stream_offer_pins"
    __table_args__ = (CheckConstraint("share BETWEEN 0 AND 100", name="ck_pin_share_range"),)

    stream_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    offer_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    share: Mapped[int]


EDITOR_ORIGIN = "editor"
KEITARO_ORIGIN = "keitaro"


class RemovedOffer(Base):
    """An offer taken out of a stream, in our editor or Keitaro, kept until brought back (D10).

    NOTE: `pinned_share` is the share the offer was pinned at when it left, or null when it wasn't
    pinned; bringing it back restores that pin.
    """

    __tablename__ = "removed_offers"
    __table_args__ = (
        CheckConstraint(
            f"origin IN ('{EDITOR_ORIGIN}', '{KEITARO_ORIGIN}')", name="ck_removed_offer_origin"
        ),
        CheckConstraint(
            "pinned_share BETWEEN 0 AND 100", name="ck_removed_offer_pinned_share_range"
        ),
    )

    stream_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    offer_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    removed_at: Mapped[datetime] = mapped_column(UTCDateTime())
    origin: Mapped[str] = mapped_column(server_default=EDITOR_ORIGIN)
    pinned_share: Mapped[int | None]


class StreamSeenOffer(Base):
    """An offer id a stream held when we last read or saved it; ids only (D17).

    IMPORTANT: `seen_at` is when a writer stamped the row, so a read whose Keitaro fetch started
    earlier can tell its view is stale and leave the stream alone.
    """

    __tablename__ = "stream_seen_offers"

    stream_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    offer_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    seen_at: Mapped[datetime] = mapped_column(UTCDateTime())
