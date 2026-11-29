"""Persisted models: what Keitaro can't hold for us (`plans/plan.md` D2)."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import CheckConstraint
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from adrobot.db import Base, UTCDateTime, upsert_by_stream_offer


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


@dataclass(frozen=True)
class PinWrite:
    stream_id: int
    offer_id: int
    share: int


async def upsert_stream_offer_pins(session: AsyncSession, pins: Sequence[PinWrite]) -> None:
    """Insert or update pinned shares in the open transaction."""
    await upsert_by_stream_offer(
        session,
        StreamOfferPin,
        [
            {"stream_id": pin.stream_id, "offer_id": pin.offer_id, "share": pin.share}
            for pin in pins
        ],
        lambda excluded: {"share": excluded.share},
    )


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

    NOTE: `seen_at` records when the offer set was last written, including for a downgrade to 0003.
    """

    __tablename__ = "stream_seen_offers"

    stream_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    offer_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    seen_at: Mapped[datetime] = mapped_column(UTCDateTime())


class StreamObservation(Base):
    """The latest accepted observation of an offer stream, including an empty stream."""

    __tablename__ = "stream_observations"

    stream_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    observed_at: Mapped[datetime] = mapped_column(UTCDateTime())
