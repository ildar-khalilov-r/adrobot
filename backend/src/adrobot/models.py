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


class RemovedOffer(Base):
    """An offer taken out of a stream through our editor, kept until brought back (D10)."""

    __tablename__ = "removed_offers"

    stream_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    offer_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    removed_at: Mapped[datetime] = mapped_column(UTCDateTime())
