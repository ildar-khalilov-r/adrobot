"""Campaign creation: a Keitaro campaign, its geo stream and its offer stream, or nothing."""

import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.errors import CampaignCreationError, CreationStep, KeitaroError
from adrobot.keitaro.client import KeitaroClient
from adrobot.keitaro.models import (
    CampaignCreate,
    OfferEntryIn,
    StreamCreate,
    StreamFilter,
)
from adrobot.models import CreatedCampaign
from adrobot.services.seen_offers import set_seen

logger = logging.getLogger(__name__)

GEO_REDIRECT_URL = "https://google.com"
OFFER_SHARE = 100


@dataclass(frozen=True)
class CampaignSpec:
    """The validated inputs of one creation."""

    name: str
    geo: str
    offer_id: int
    domain_id: int
    group_id: int
    traffic_source_id: int


@dataclass(frozen=True)
class CreationResult:
    """The Keitaro ids of what one creation made."""

    campaign_id: int
    geo_stream_id: int
    offer_stream_id: int


async def create_campaign(
    session: AsyncSession, keitaro: KeitaroClient, spec: CampaignSpec
) -> CreationResult:
    """Create the campaign, then the geo stream above the offer stream (A5), then record it.

    NOTE: any failure after the campaign exists deletes it (D5). The local row is added and
    committed once, after every Keitaro call has succeeded (D16).

    IMPORTANT: raises `CampaignCreationError` naming the failed step. Any other failure after the
    campaign exists (a database error, a cancelled request) deletes it too and re-raises as is.
    """
    step: CreationStep = "campaign"
    campaign_id: int | None = None
    try:
        campaign = await keitaro.create_campaign(
            CampaignCreate(
                name=spec.name,
                domain_id=spec.domain_id,
                group_id=spec.group_id,
                traffic_source_id=spec.traffic_source_id,
            )
        )
        campaign_id = campaign.id

        step = "geo_stream"
        geo_stream = await keitaro.create_stream(
            StreamCreate(
                campaign_id=campaign_id,
                name=f"Geo {spec.geo}",
                type="regular",
                schema="redirect",
                action_type="http",
                action_payload=GEO_REDIRECT_URL,
                filters=[StreamFilter(name="country", mode="accept", payload=[spec.geo])],
            )
        )

        step = "offer_stream"
        offer_stream = await keitaro.create_stream(
            StreamCreate(
                campaign_id=campaign_id,
                name="Offers",
                type="default",
                schema="landings",
                offers=[OfferEntryIn(offer_id=spec.offer_id, share=OFFER_SHARE)],
            )
        )
    except KeitaroError as exc:
        orphaned = await _delete_quietly(keitaro, campaign_id)
        unknown_name = spec.name if campaign_id is None and _may_have_succeeded(exc) else None
        raise CampaignCreationError(step, exc, orphaned, unknown_name) from exc
    except BaseException:
        await _delete_quietly(keitaro, campaign_id)
        raise

    created_at = datetime.now(UTC)
    session.add(CreatedCampaign(keitaro_campaign_id=campaign_id, created_at=created_at))
    try:
        await set_seen(session, offer_stream.id, [spec.offer_id], created_at)
        await session.commit()
    except BaseException:
        try:
            await _delete_quietly(keitaro, campaign_id)
        finally:
            await session.rollback()
        raise
    return CreationResult(
        campaign_id=campaign_id, geo_stream_id=geo_stream.id, offer_stream_id=offer_stream.id
    )


def _may_have_succeeded(error: KeitaroError) -> bool:
    """Whether Keitaro may have acted on the request: no answer, or an unusable success answer."""
    return error.status is None or error.status < 400


async def _delete_quietly(keitaro: KeitaroClient, campaign_id: int | None) -> int | None:
    """Delete the campaign if one was created; return its id when the delete failed.

    IMPORTANT: the delete runs shielded, so a cancelled request still finishes it before the
    cancellation propagates.
    """
    if campaign_id is None:
        return None
    deletion = asyncio.ensure_future(keitaro.delete_campaign(campaign_id))
    try:
        await asyncio.shield(deletion)
    except asyncio.CancelledError:
        await asyncio.gather(deletion, return_exceptions=True)
        raise
    except KeitaroError:
        logger.exception("Rollback failed: campaign %s may remain in Keitaro", campaign_id)
        return campaign_id
    return None
