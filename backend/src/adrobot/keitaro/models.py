"""Pydantic models of the Keitaro Admin API: only the fields the app uses (plans/plan.md)."""

from pydantic import BaseModel, ConfigDict, Field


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


class StreamOffer(KeitaroModel):
    """An offer entry as Keitaro returns it; `share` is an integer percent."""

    id: int
    stream_id: int
    offer_id: int
    state: str
    share: int


class Stream(KeitaroModel):
    """A stream, with its offer entries."""

    id: int
    name: str
    campaign_id: int
    position: int
    state: str
    type: str
    schema_: str = Field(alias="schema")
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
    state: str = "active"


class StreamFilter(KeitaroModel):
    """A stream filter as sent on create, e.g. `country` / `accept` / `["GM"]`."""

    name: str
    mode: str
    payload: list[str]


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
