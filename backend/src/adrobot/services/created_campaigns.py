"""The created-campaigns view: our records joined live with each campaign's Keitaro state."""

import asyncio
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.errors import KeitaroError
from adrobot.keitaro.client import KeitaroClient
from adrobot.models import CreatedCampaign

MAX_IN_FLIGHT = 5
NOT_FOUND = 404
CAMPAIGN_NOT_FOUND = "Campaign not found"


@dataclass(frozen=True)
class CreatedCampaignRow:
    """One created campaign; `name` and `state` are None when Keitaro no longer has it."""

    keitaro_campaign_id: int
    created_at: datetime
    name: str | None
    state: str | None
    deleted: bool


@dataclass(frozen=True)
class CreatedCampaignsResult:
    """One page of rows plus the total number of recorded campaigns."""

    items: list[CreatedCampaignRow]
    total: int


async def list_created_campaigns(
    session: AsyncSession, keitaro: KeitaroClient, offset: int, limit: int
) -> CreatedCampaignsResult:
    """Read a page of our records, newest first, and fetch each campaign from Keitaro.

    IMPORTANT: at most `MAX_IN_FLIGHT` Keitaro requests run at once.

    IMPORTANT: a Keitaro 404 makes that row `deleted` only when the body is Keitaro's
    `{"error": "Campaign not found"}`, so a wrong base URL or path (a route 404 with another body)
    is not mistaken for a deletion.

    IMPORTANT: any other `KeitaroError` fails the whole page once every lookup has finished, and the
    error raised is the one of the earliest record in page order. Any other exception is a bug:
    it cancels the requests still running and reaches the generic handler as an `ExceptionGroup`.
    """
    total = await session.scalar(select(func.count()).select_from(CreatedCampaign)) or 0
    records = (
        await session.scalars(
            select(CreatedCampaign)
            .order_by(CreatedCampaign.created_at.desc(), CreatedCampaign.id.desc())
            .offset(offset)
            .limit(limit)
        )
    ).all()

    gate = asyncio.Semaphore(MAX_IN_FLIGHT)

    async def build_row(record: CreatedCampaign) -> CreatedCampaignRow | KeitaroError:
        created_at = record.created_at
        async with gate:
            try:
                campaign = await keitaro.get_campaign(record.keitaro_campaign_id)
            except KeitaroError as exc:
                if exc.status != NOT_FOUND or exc.body != CAMPAIGN_NOT_FOUND:
                    return exc
                return CreatedCampaignRow(
                    record.keitaro_campaign_id, created_at, None, None, deleted=True
                )
        return CreatedCampaignRow(
            record.keitaro_campaign_id, created_at, campaign.name, campaign.state, deleted=False
        )

    async with asyncio.TaskGroup() as group:
        tasks = [group.create_task(build_row(record)) for record in records]
    outcomes = [task.result() for task in tasks]
    for outcome in outcomes:
        if isinstance(outcome, KeitaroError):
            raise outcome
    return CreatedCampaignsResult(
        items=[outcome for outcome in outcomes if isinstance(outcome, CreatedCampaignRow)],
        total=total,
    )
