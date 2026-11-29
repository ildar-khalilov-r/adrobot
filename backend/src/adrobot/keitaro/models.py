"""Pydantic models of the Keitaro Admin API: only the fields the app uses (plans/plan.md)."""

from datetime import UTC, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator

NEW_OFFER_STATE = "active"


class KeitaroModel(BaseModel):
    """Base of every Keitaro payload; unknown response fields are ignored."""

    model_config = ConfigDict(extra="ignore")


class Offer(KeitaroModel):
    """An offer from `GET /offers`."""

    id: int
    name: str
    state: str
    country: list[str]


class NamedItem(KeitaroModel):
    """A group, domain or traffic source as a dropdown needs it."""

    id: int
    name: str


class Campaign(KeitaroModel):
    """A campaign; `domain_id` and `domain` are null when none is bound."""

    id: int
    name: str
    state: str
    group_id: int
    traffic_source_id: int
    domain_id: int | None
    domain: str | None


class CampaignDetail(Campaign):
    """Fields a campaign exposes to the editor."""

    alias: str
    type: str
    group: str
    cost_type: str
    cost_value: Decimal
    cost_currency: str
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at")
    @classmethod
    def normalize_timestamp(cls, timestamp: datetime) -> datetime:
        return (
            timestamp.replace(tzinfo=UTC) if timestamp.tzinfo is None else timestamp.astimezone(UTC)
        )


class StreamOffer(KeitaroModel):
    """An offer entry as Keitaro returns it; `share` is an integer percent."""

    id: int
    stream_id: int
    offer_id: int
    state: str
    share: int


class StreamFilter(KeitaroModel):
    """A stream filter, e.g. `country` / `accept` / `["GM"]`."""

    name: str
    mode: str
    payload: JsonValue


class Stream(KeitaroModel):
    """A stream, with its offer entries."""

    id: int
    name: str
    campaign_id: int
    position: int
    state: str
    type: str
    schema_: str = Field(alias="schema")
    action_type: str | None = None
    action_payload: str | None = None
    filters: list[StreamFilter] = Field(default_factory=list[StreamFilter])
    offers: list[StreamOffer]


class CampaignCreate(KeitaroModel):
    """Body of `POST /campaigns`."""

    name: str
    domain_id: int
    group_id: int
    traffic_source_id: int


class OfferEntryIn(KeitaroModel):
    """An offer entry as sent to Keitaro."""

    offer_id: int
    share: int
    state: str = NEW_OFFER_STATE


class StreamCreate(KeitaroModel):
    """Body of `POST /streams`; unset optional fields are not sent."""

    campaign_id: int
    name: str
    type: str
    schema_: str = Field(alias="schema")
    action_type: str | None = None
    action_payload: str | None = None
    filters: list[StreamFilter] | None = None
    offers: list[OfferEntryIn] | None = None
