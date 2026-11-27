"""The HTTP contract: every request and response body the API exposes (mirrored by the frontend)."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from adrobot.errors import CreationStep, SaveStep

PositiveId = Annotated[int, Field(gt=0)]


class FieldError(BaseModel):
    """One invalid request field: where it is and what is wrong."""

    loc: list[str | int]
    message: str


class ErrorBody(BaseModel):
    """Body of every error response.

    NOTE: `fields` is present only for validation failures, `step` only when a campaign creation
    or stream save step failed.
    """

    error: str
    fields: list[FieldError] | None = None
    step: CreationStep | SaveStep | None = None


class CreateCampaignRequest(BaseModel):
    """Body of `POST /api/campaigns`; `geo` is an ISO 3166-1 alpha-2 code (A1), format only."""

    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    geo: Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")]
    offer_id: PositiveId
    domain_id: PositiveId
    group_id: PositiveId
    traffic_source_id: PositiveId


class CampaignCreated(BaseModel):
    """Body of the `201` answer: the Keitaro ids of what was created."""

    campaign_id: int
    geo_stream_id: int
    offer_stream_id: int
    name: str


MAX_OFFSET = 2**31 - 1


class PageParams(BaseModel):
    """Query parameters of a paged list."""

    offset: Annotated[int, Field(ge=0, le=MAX_OFFSET)] = 0
    limit: Annotated[int, Field(ge=1, le=100)] = 20


class CreatedCampaignItem(BaseModel):
    """A campaign Adrobot created; `name` and `state` are null when `deleted` in Keitaro."""

    model_config = ConfigDict(from_attributes=True)

    keitaro_campaign_id: int
    created_at: datetime
    name: str | None
    state: str | None
    deleted: bool


class CreatedCampaignsPage(BaseModel):
    """Body of `GET /api/campaigns/created`."""

    items: list[CreatedCampaignItem]
    total: int
    offset: int
    limit: int


class CampaignSummary(BaseModel):
    """A Keitaro campaign as the editor lists it."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    state: str


class CampaignsPage(BaseModel):
    """Body of `GET /api/campaigns`; Keitaro reports no total, so there is none."""

    items: list[CampaignSummary]
    offset: int
    limit: int


class StreamOfferView(BaseModel):
    """An offer of a stream as Keitaro holds it.

    NOTE: `pinned_share` is the value stored with the pin, set exactly when `pinned` is true; it
    can differ from `share` when the stream was changed directly in Keitaro.
    """

    model_config = ConfigDict(from_attributes=True)

    offer_id: int
    share: int
    state: str
    pinned: bool
    pinned_share: int | None


class RemovedOfferView(BaseModel):
    """An offer removed from a stream and still in its history.

    NOTE: `origin` is `keitaro` when we noticed the removal after the fact, so `removed_at` is when
    we noticed it.
    """

    model_config = ConfigDict(from_attributes=True)

    offer_id: int
    removed_at: datetime
    origin: Literal["editor", "keitaro"]
    pinned_share: int | None


class StreamView(BaseModel):
    """A `landings` stream: its offers in Keitaro's order and its removed offers, newest first."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    position: int
    state: str
    offers: list[StreamOfferView]
    removed: list[RemovedOfferView]


class CampaignDetail(BaseModel):
    """Body of `GET /api/campaigns/{id}`: the campaign and each of its `landings` streams."""

    campaign: CampaignSummary
    streams: list[StreamView]


class DraftOfferIn(BaseModel):
    """One offer of a draft; `share` is the client's computed share (D4), the pin when `pinned`."""

    model_config = ConfigDict(extra="forbid")

    offer_id: PositiveId
    share: Annotated[int, Field(ge=0, le=100)]
    pinned: bool


class RemovedOfferIn(BaseModel):
    """An offer taken out in a draft; `pinned_share` is its pin at that moment, null if unpinned."""

    model_config = ConfigDict(extra="forbid")

    offer_id: PositiveId
    pinned_share: Annotated[int, Field(ge=0, le=100)] | None


MAX_DRAFT_LIST = 500


class SaveStreamRequest(BaseModel):
    """Body of `PUT /api/streams/{id}/offers`: the full draft of one stream.

    NOTE: `removed` are offers taken out in this draft (they get a history row);
    `removed_completely` are offers whose history row the user also cleared.
    """

    model_config = ConfigDict(extra="forbid")

    offers: Annotated[list[DraftOfferIn], Field(max_length=MAX_DRAFT_LIST)]
    removed: Annotated[list[RemovedOfferIn], Field(max_length=MAX_DRAFT_LIST)] = []
    removed_completely: Annotated[list[PositiveId], Field(max_length=MAX_DRAFT_LIST)] = []


class Option(BaseModel):
    """A domain, group or traffic source for a dropdown."""

    id: int
    name: str


class OfferOption(BaseModel):
    """An offer for the offer picker."""

    id: int
    name: str
    state: str
    country: list[str]
