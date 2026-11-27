"""Editor routes: the campaign reads and `PUT /api/streams/{id}/offers`."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.api.dependencies import get_keitaro_client, get_session
from adrobot.api.schemas import (
    CampaignDetail,
    CampaignsPage,
    CampaignSummary,
    ErrorBody,
    PageParams,
    PositiveId,
    SaveStreamRequest,
    StreamView,
)
from adrobot.keitaro.client import KeitaroClient
from adrobot.services.editor import get_campaign_state, list_campaigns
from adrobot.services.shares import DraftOffer
from adrobot.services.stream_save import RemovedDraftOffer, StreamDraft, save_stream

router = APIRouter(prefix="/api", tags=["editor"])


@router.get(
    "/campaigns",
    responses={
        422: {"model": ErrorBody, "description": "Invalid `offset` or `limit`"},
        502: {"model": ErrorBody, "description": "A Keitaro call failed"},
    },
)
async def list_campaigns_route(
    page: Annotated[PageParams, Query()],
    keitaro: Annotated[KeitaroClient, Depends(get_keitaro_client)],
) -> CampaignsPage:
    """List Keitaro's campaigns, newest first."""
    campaigns = await list_campaigns(keitaro, page.offset, page.limit)
    return CampaignsPage(
        items=[CampaignSummary.model_validate(c) for c in campaigns],
        offset=page.offset,
        limit=page.limit,
    )


@router.get(
    "/campaigns/{campaign_id}",
    responses={
        404: {"model": ErrorBody, "description": "No such campaign in Keitaro"},
        422: {"model": ErrorBody, "description": "Invalid campaign id"},
        502: {"model": ErrorBody, "description": "A Keitaro call failed"},
    },
)
async def get_campaign_route(
    campaign_id: Annotated[PositiveId, Path()],
    session: Annotated[AsyncSession, Depends(get_session)],
    keitaro: Annotated[KeitaroClient, Depends(get_keitaro_client)],
) -> CampaignDetail:
    """A campaign with each `landings` stream, its pins and its removed offers."""
    state = await get_campaign_state(session, keitaro, campaign_id)
    return CampaignDetail(
        campaign=CampaignSummary.model_validate(state.campaign),
        streams=[StreamView.model_validate(stream) for stream in state.streams],
    )


@router.put(
    "/streams/{stream_id}/offers",
    responses={
        404: {"model": ErrorBody, "description": "No such stream in Keitaro"},
        409: {"model": ErrorBody, "description": "An offer appears twice in the draft"},
        422: {"model": ErrorBody, "description": "The draft breaks a share rule"},
        502: {"model": ErrorBody, "description": "A Keitaro call failed; `step` names which"},
    },
)
async def save_stream_route(
    stream_id: Annotated[PositiveId, Path()],
    body: SaveStreamRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    keitaro: Annotated[KeitaroClient, Depends(get_keitaro_client)],
) -> StreamView:
    """Save a stream's full draft to Keitaro, with its pins and removal history."""
    draft = StreamDraft(
        offers=[DraftOffer(o.offer_id, o.share, o.pinned) for o in body.offers],
        removed=[RemovedDraftOffer(o.offer_id, o.pinned_share) for o in body.removed],
        removed_completely=body.removed_completely,
    )
    state = await save_stream(session, keitaro, stream_id, draft)
    return StreamView.model_validate(state)
