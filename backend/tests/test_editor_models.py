import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.models import RemovedOffer, StreamOfferPin, StreamSeenOffer
from tests.support import NOW


async def test_a_pin_is_unique_per_stream_and_offer(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        session.add(StreamOfferPin(stream_id=1, offer_id=2, share=10))
        await session.commit()
        session.add(StreamOfferPin(stream_id=1, offer_id=2, share=20))
        with pytest.raises(IntegrityError):
            await session.commit()


async def test_the_same_offer_may_be_pinned_in_two_streams(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        session.add_all(
            [
                StreamOfferPin(stream_id=1, offer_id=2, share=10),
                StreamOfferPin(stream_id=3, offer_id=2, share=10),
            ]
        )
        await session.commit()


@pytest.mark.parametrize("share", [-1, 101])
async def test_a_pin_share_outside_0_to_100_is_rejected(
    session_factory: async_sessionmaker[AsyncSession], share: int
) -> None:
    async with session_factory() as session:
        session.add(StreamOfferPin(stream_id=1, offer_id=2, share=share))
        with pytest.raises(IntegrityError):
            await session.commit()


async def test_a_removed_offer_defaults_to_the_editor_origin(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        session.add(RemovedOffer(stream_id=1, offer_id=2, removed_at=NOW))
        await session.commit()
        origin = await session.scalar(select(RemovedOffer.origin))
    assert origin == "editor"


async def test_a_removed_offer_origin_outside_the_two_values_is_rejected(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        session.add(RemovedOffer(stream_id=1, offer_id=2, removed_at=NOW, origin="somewhere"))
        with pytest.raises(IntegrityError):
            await session.commit()


async def test_a_seen_offer_is_unique_per_stream_and_offer(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        session.add(StreamSeenOffer(stream_id=1, offer_id=2, seen_at=NOW))
        await session.commit()
        session.add(StreamSeenOffer(stream_id=1, offer_id=2, seen_at=NOW))
        with pytest.raises(IntegrityError):
            await session.commit()


async def test_a_removed_offer_is_unique_per_stream_and_offer(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        session.add(RemovedOffer(stream_id=1, offer_id=2, removed_at=NOW))
        await session.commit()
        session.add(RemovedOffer(stream_id=1, offer_id=2, removed_at=NOW))
        with pytest.raises(IntegrityError):
            await session.commit()
