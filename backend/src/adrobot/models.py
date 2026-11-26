"""Persisted models: what Keitaro can't hold for us (`plans/plan.md` D2)."""

from datetime import datetime

from sqlalchemy import DateTime
from sqlalchemy.orm import Mapped, mapped_column

from adrobot.db import Base


class CreatedCampaign(Base):
    """The Creator's record that it made a Keitaro campaign, and when."""

    __tablename__ = "created_campaigns"

    id: Mapped[int] = mapped_column(primary_key=True)
    keitaro_campaign_id: Mapped[int] = mapped_column(unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
