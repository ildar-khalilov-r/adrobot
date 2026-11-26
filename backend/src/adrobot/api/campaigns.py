"""Creator route: `POST /api/campaigns`."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.api.dependencies import get_keitaro_client, get_session
from adrobot.api.schemas import CampaignCreated, CreateCampaignRequest, ErrorBody
from adrobot.keitaro.client import KeitaroClient
from adrobot.services.creator import CampaignSpec, create_campaign

router = APIRouter(prefix="/api", tags=["campaigns"])


@router.post(
    "/campaigns",
    status_code=201,
    responses={
        422: {"model": ErrorBody, "description": "Invalid input"},
        502: {"model": ErrorBody, "description": "A Keitaro call failed; `step` names which"},
    },
)
async def create_campaign_route(
    body: CreateCampaignRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    keitaro: Annotated[KeitaroClient, Depends(get_keitaro_client)],
) -> CampaignCreated:
    """Create a Keitaro campaign with a geo stream and an offer stream, or nothing at all."""
    spec = CampaignSpec(**body.model_dump())
    result = await create_campaign(session, keitaro, spec)
    return CampaignCreated(
        campaign_id=result.campaign_id,
        geo_stream_id=result.geo_stream_id,
        offer_stream_id=result.offer_stream_id,
        name=spec.name,
    )
