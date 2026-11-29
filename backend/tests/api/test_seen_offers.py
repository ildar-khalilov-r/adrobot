from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient, MockTransport, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.config import Settings
from adrobot.keitaro.client import KeitaroClient, build_http_client
from adrobot.keitaro.models import Stream
from adrobot.models import RemovedOffer, StreamObservation, StreamOfferPin, StreamSeenOffer
from adrobot.services.editor import get_campaign_state
from adrobot.services.seen_offers import set_seen
from adrobot.services.stream_locks import StreamLocks
from tests.support import NOW, FakeKeitaro, make_client, seed


async def seen(factory: async_sessionmaker[AsyncSession], stream_id: int = 50) -> set[int]:
    async with factory() as session:
        rows = await session.scalars(
            select(StreamSeenOffer).where(StreamSeenOffer.stream_id == stream_id)
        )
        return {row.offer_id for row in rows}


async def history(
    factory: async_sessionmaker[AsyncSession], stream_id: int = 50
) -> dict[int, RemovedOffer]:
    async with factory() as session:
        rows = await session.scalars(
            select(RemovedOffer).where(RemovedOffer.stream_id == stream_id)
        )
        return {row.offer_id: row for row in rows}


def seed_stream(fake: FakeKeitaro) -> None:
    fake.add_campaign(5, "Five")
    fake.add_stream(5, 50, offers=[(1, 50), (2, 50)])


async def open_editor(client: AsyncClient) -> Response:
    return await client.get("/api/campaigns/5")


async def save(
    client: AsyncClient,
    offers: list[tuple[int, int]],
    removed: list[int] | None = None,
    removed_completely: list[int] | None = None,
) -> Response:
    body = {
        "offers": [
            {"offer_id": offer_id, "share": share, "pinned": False} for offer_id, share in offers
        ],
        "removed": [{"offer_id": offer_id, "pinned_share": None} for offer_id in removed or []],
        "removed_completely": removed_completely or [],
    }
    return await client.put("/api/streams/50/offers", json=body)


async def test_the_first_read_remembers_the_offers_and_records_no_removal(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)

    response = await open_editor(client)

    assert response.json()["streams"][0]["removed"] == []
    assert await seen(session_factory) == {1, 2}
    assert await history(session_factory) == {}


async def test_an_offer_removed_in_keitaro_between_two_reads_enters_the_history(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 100)])

    response = await open_editor(client)

    (entry,) = response.json()["streams"][0]["removed"]
    assert (entry["offer_id"], entry["origin"]) == (2, "keitaro")
    rows = await history(session_factory)
    assert {k: (v.origin, v.removed_at.tzinfo is not None) for k, v in rows.items()} == {
        2: ("keitaro", True)
    }
    assert await seen(session_factory) == {1}


async def test_a_pinned_offer_that_vanishes_in_keitaro_moves_its_pin_into_the_history(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await seed(
        session_factory,
        StreamOfferPin(stream_id=50, offer_id=1, share=40),
        StreamOfferPin(stream_id=50, offer_id=2, share=30),
    )
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 100)])

    response = await open_editor(client)

    (entry,) = response.json()["streams"][0]["removed"]
    assert (entry["offer_id"], entry["pinned_share"]) == (2, 30)
    assert {k: (v.origin, v.pinned_share) for k, v in (await history(session_factory)).items()} == {
        2: ("keitaro", 30)
    }
    async with session_factory() as session:
        pins = {p.offer_id: p.share for p in await session.scalars(select(StreamOfferPin))}
    assert pins == {1: 40}


async def test_a_vanished_pin_fills_an_existing_history_row_without_a_share(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await seed(
        session_factory,
        StreamSeenOffer(stream_id=50, offer_id=1, seen_at=NOW),
        StreamSeenOffer(stream_id=50, offer_id=2, seen_at=NOW),
        StreamOfferPin(stream_id=50, offer_id=2, share=30),
        RemovedOffer(stream_id=50, offer_id=2, removed_at=NOW, origin="editor"),
    )
    fake_keitaro.set_offers(50, [(1, 100)])

    await open_editor(client)

    row = (await history(session_factory))[2]
    assert (row.origin, row.removed_at, row.pinned_share) == ("editor", NOW, 30)


async def test_an_unpinned_offer_that_vanishes_in_keitaro_has_a_null_pinned_share(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 100)])

    await open_editor(client)

    assert {k: v.pinned_share for k, v in (await history(session_factory)).items()} == {2: None}


async def test_a_second_read_changes_nothing(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 100)])
    first = (await open_editor(client)).json()
    noticed_at = (await history(session_factory))[2].removed_at

    second = (await open_editor(client)).json()

    assert second == first
    rows = await history(session_factory)
    assert list(rows) == [2]
    assert rows[2].removed_at == noticed_at
    assert await seen(session_factory) == {1}


async def test_an_existing_history_row_is_kept_when_the_offer_vanishes_again(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await seed(
        session_factory,
        StreamSeenOffer(stream_id=50, offer_id=1, seen_at=NOW),
        StreamSeenOffer(stream_id=50, offer_id=2, seen_at=NOW),
        RemovedOffer(stream_id=50, offer_id=2, removed_at=NOW, origin="editor"),
    )
    fake_keitaro.set_offers(50, [(1, 100)])

    await open_editor(client)

    row = (await history(session_factory))[2]
    assert (row.origin, row.removed_at) == ("editor", NOW)


async def test_an_editor_removal_stays_an_editor_row_and_is_not_redetected(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)

    saved = await save(client, [(1, 100)], removed=[2])

    assert saved.status_code == 200
    assert saved.json()["removed"][0]["origin"] == "editor"
    assert await seen(session_factory) == {1}
    await open_editor(client)
    rows = await history(session_factory)
    assert {k: v.origin for k, v in rows.items()} == {2: "editor"}


async def test_a_completely_removed_offer_is_not_redetected(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 100)])
    await open_editor(client)
    assert list(await history(session_factory)) == [2]

    saved = await save(client, [(1, 100)], removed_completely=[2])

    assert saved.status_code == 200
    assert await history(session_factory) == {}
    await open_editor(client)
    assert await history(session_factory) == {}
    assert await seen(session_factory) == {1}


async def test_restoring_an_offer_removed_in_keitaro_clears_its_row(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 100)])
    await open_editor(client)

    saved = await save(client, [(1, 50), (2, 50)])

    assert saved.status_code == 200
    assert saved.json()["removed"] == []
    assert await history(session_factory) == {}
    assert await seen(session_factory) == {1, 2}


async def test_an_offer_added_back_in_keitaro_is_hidden_but_its_row_is_kept(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 100)])
    await open_editor(client)
    fake_keitaro.set_offers(50, [(1, 50), (2, 50)])

    response = await open_editor(client)

    assert response.json()["streams"][0]["removed"] == []
    assert list(await history(session_factory)) == [2]
    assert await seen(session_factory) == {1, 2}


async def test_each_stream_is_reconciled_on_its_own(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50, offers=[(1, 50), (2, 50)], position=1)
    fake_keitaro.add_stream(5, 51, offers=[(1, 50), (2, 50)], position=2)
    await open_editor(client)
    fake_keitaro.set_offers(51, [(2, 100)])

    await open_editor(client)

    assert await history(session_factory, 50) == {}
    assert list(await history(session_factory, 51)) == [1]
    assert await seen(session_factory, 50) == {1, 2}
    assert await seen(session_factory, 51) == {2}


async def seen_stamps(
    factory: async_sessionmaker[AsyncSession], stream_id: int = 50
) -> dict[int, datetime]:
    async with factory() as session:
        rows = await session.scalars(
            select(StreamSeenOffer).where(StreamSeenOffer.stream_id == stream_id)
        )
        return {row.offer_id: row.seen_at for row in rows}


async def test_an_unchanged_read_advances_only_the_observation_timestamp(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    first = await seen_stamps(session_factory)
    async with session_factory() as session:
        first_observed = await session.get(StreamObservation, 50)
    assert first_observed is not None

    await open_editor(client)

    assert await seen_stamps(session_factory) == first
    async with session_factory() as session:
        next_observed = await session.get(StreamObservation, 50)
    assert next_observed is not None
    assert next_observed.observed_at > first_observed.observed_at


async def test_a_read_with_a_keitaro_change_restamps_the_seen_offers(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    first = await seen_stamps(session_factory)
    fake_keitaro.set_offers(50, [(1, 100)])

    await open_editor(client)

    second = await seen_stamps(session_factory)
    assert set(second) == {1}
    assert second[1] > first[1]


class InterleavedList(KeitaroClient):
    """A client that runs an overlapping request after fetching the streams."""

    def __init__(self, http: AsyncClient, after_fetch: Callable[[], Awaitable[None]]) -> None:
        super().__init__(http)
        self._after_fetch = after_fetch

    async def list_streams(self, campaign_id: int) -> list[Stream]:
        streams = await super().list_streams(campaign_id)
        await self._after_fetch()
        return streams


async def test_a_read_that_fetched_before_a_save_leaves_the_stream_alone(
    settings: Settings,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    keitaro, _ = make_client(settings, fake_keitaro.handle)
    locks = StreamLocks()
    async with session_factory() as session:
        await get_campaign_state(session, keitaro, locks, 5)
    assert await seen(session_factory) == {1, 2}

    async def save_removing_offer_two() -> None:
        fake_keitaro.set_offers(50, [(1, 100)])
        async with session_factory() as other:
            await set_seen(other, 50, {1}, datetime.now(UTC) + timedelta(minutes=1))
            await other.commit()

    racing = InterleavedList(
        build_http_client(settings, transport=MockTransport(fake_keitaro.handle)),
        save_removing_offer_two,
    )
    async with session_factory() as session:
        await get_campaign_state(session, racing, locks, 5)
    await racing.aclose()

    assert await seen(session_factory) == {1}
    assert await history(session_factory) == {}
    async with session_factory() as session:
        await get_campaign_state(session, keitaro, locks, 5)
    assert await seen(session_factory) == {1}
    assert await history(session_factory) == {}
    await keitaro.aclose()


@pytest.mark.parametrize("current", [[(1, 50), (2, 50)], []])
async def test_an_unchanged_or_empty_read_blocks_older_snapshots(
    settings: Settings,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
    current: list[tuple[int, int]],
) -> None:
    seed_stream(fake_keitaro)
    locks = StreamLocks()
    keitaro, _ = make_client(settings, fake_keitaro.handle)
    fake_keitaro.set_offers(50, current)
    async with session_factory() as session:
        await get_campaign_state(session, keitaro, locks, 5)

    async def read_newer_snapshot() -> None:
        fake_keitaro.set_offers(50, current)
        async with session_factory() as other:
            await get_campaign_state(other, keitaro, locks, 5)

    fake_keitaro.set_offers(50, [(1, 100)])
    racing = InterleavedList(
        build_http_client(settings, transport=MockTransport(fake_keitaro.handle)),
        read_newer_snapshot,
    )
    async with session_factory() as session:
        await get_campaign_state(session, racing, locks, 5)
    await racing.aclose()

    assert await seen(session_factory) == {offer_id for offer_id, _ in current}
    assert await history(session_factory) == {}
    async with session_factory() as session:
        await get_campaign_state(session, keitaro, locks, 5)
    assert await history(session_factory) == {}
    await keitaro.aclose()


async def test_a_failed_keitaro_read_records_nothing(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await open_editor(client)
    fake_keitaro.failures["GET campaigns/5/streams"] = 500

    response = await open_editor(client)

    assert response.status_code == 502
    assert await seen(session_factory) == {1, 2}
    assert await history(session_factory) == {}
