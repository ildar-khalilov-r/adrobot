"""The HTTP contract: every request and response body the API exposes (mirrored by the frontend)."""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from adrobot.errors import CreationStep

PositiveId = Annotated[int, Field(gt=0)]


class FieldError(BaseModel):
    """One invalid request field: where it is and what is wrong."""

    loc: list[str | int]
    message: str


class ErrorBody(BaseModel):
    """Body of every error response.

    `fields` is present only for validation failures, `step` only when a campaign creation step
    failed.
    """

    error: str
    fields: list[FieldError] | None = None
    step: CreationStep | None = None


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
