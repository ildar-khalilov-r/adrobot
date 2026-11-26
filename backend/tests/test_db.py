from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy.exc import StatementError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.models import CreatedCampaign


async def test_created_at_round_trips_as_aware_utc(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    moment = datetime(2026, 11, 26, 12, 0, tzinfo=timezone(timedelta(hours=3)))
    async with session_factory() as session:
        session.add(CreatedCampaign(keitaro_campaign_id=1, created_at=moment))
        await session.commit()

    async with session_factory() as session:
        stored = await session.get(CreatedCampaign, 1)

    assert stored is not None
    assert stored.created_at == datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
    assert stored.created_at.utcoffset() == timedelta(0)


async def test_naive_created_at_is_rejected(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        session.add(CreatedCampaign(keitaro_campaign_id=1, created_at=datetime(2026, 11, 26)))
        with pytest.raises(StatementError, match="naive datetime"):
            await session.commit()
