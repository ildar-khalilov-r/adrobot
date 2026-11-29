import asyncio
from datetime import datetime

import pytest
from httpx import AsyncClient, MockTransport, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.config import Settings
from adrobot.keitaro.client import KeitaroClient, build_http_client
from adrobot.models import RemovedOffer, StreamOfferPin
from adrobot.services.editor import StreamState
from adrobot.services.shares import DraftOffer
from adrobot.services.stream_locks import StreamLocks
from adrobot.services.stream_save import StreamDraft, save_stream
from tests.support import NOW, FakeKeitaro, seed

URL = "/api/streams/50/offers"


def offer(offer_id: int, share: int, pinned: bool = False) -> dict[str, object]:
    return {"offer_id": offer_id, "share": share, "pinned": pinned}


def gone(offer_id: int, pinned_share: int | None = None) -> dict[str, object]:
    return {"offer_id": offer_id, "pinned_share": pinned_share}


async def save(
    client: AsyncClient,
    offers: list[dict[str, object]],
    removed: list[int | dict[str, object]] | None = None,
    removed_completely: list[int] | None = None,
) -> Response:
    body = {
        "offers": offers,
        "removed": [gone(r) if isinstance(r, int) else r for r in removed or []],
        "removed_completely": removed_completely or [],
    }
    return await client.put(URL, json=body)


async def pins(factory: async_sessionmaker[AsyncSession]) -> dict[int, int]:
    async with factory() as session:
        rows = await session.scalars(select(StreamOfferPin).where(StreamOfferPin.stream_id == 50))
        return {row.offer_id: row.share for row in rows}


async def history(factory: async_sessionmaker[AsyncSession]) -> set[int]:
    async with factory() as session:
        rows = await session.scalars(select(RemovedOffer).where(RemovedOffer.stream_id == 50))
        return {row.offer_id for row in rows}


async def history_rows(
    factory: async_sessionmaker[AsyncSession],
) -> dict[int, tuple[datetime, str, int | None]]:
    async with factory() as session:
        rows = await session.scalars(select(RemovedOffer).where(RemovedOffer.stream_id == 50))
        return {row.offer_id: (row.removed_at, row.origin, row.pinned_share) for row in rows}


def seed_stream(fake: FakeKeitaro) -> None:
    fake.add_campaign(5, "Five")
    fake.add_stream(5, 50, offers=[(1, 50), (2, 50)])


async def test_save_puts_offers_persists_pins_and_returns_the_stream(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 70, pinned=True), offer(2, 30)])

    assert response.status_code == 200
    body = response.json()
    assert (body["schema"], body["type"], body["filters"]) == ("landings", "regular", [])
    assert body["action_type"] is None
    assert body["action_payload"] is None
    assert [(o["offer_id"], o["share"], o["pinned"]) for o in body["offers"]] == [
        (1, 70, True),
        (2, 30, False),
    ]
    assert body["offers"][0]["pinned_share"] == 70
    assert fake_keitaro.offers_sent(50) == [
        {"offer_id": 1, "share": 70, "state": "active"},
        {"offer_id": 2, "share": 30, "state": "active"},
    ]
    assert await pins(session_factory) == {1: 70}


async def test_same_stream_saves_serialize_the_upstream_read_and_local_commit(
    settings: Settings, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    fake = FakeKeitaro()
    seed_stream(fake)
    first_applied = asyncio.Event()
    release_first = asyncio.Event()
    second_started = asyncio.Event()

    async def handler(request: Request) -> Response:
        response = fake.handle(request)
        if request.method == "PUT" and len(fake.calls) == 2:
            first_applied.set()
            await release_first.wait()
        return response

    locks = StreamLocks()
    async with build_http_client(settings, transport=MockTransport(handler)) as upstream:
        keitaro = KeitaroClient(upstream)

        async def run_save(share: int) -> StreamState:
            draft = StreamDraft(
                [DraftOffer(1, share, True), DraftOffer(2, 100 - share, False)], [], []
            )
            async with session_factory() as session:
                if share == 60:
                    second_started.set()
                return await save_stream(session, keitaro, locks, 50, draft)

        async with asyncio.timeout(5), asyncio.TaskGroup() as group:
            first = group.create_task(run_save(70))
            await first_applied.wait()
            second = group.create_task(run_save(60))
            await second_started.wait()
            assert fake.calls == ["GET streams/50", "PUT streams/50"]
            release_first.set()

    assert fake.calls == ["GET streams/50", "PUT streams/50"] * 2
    assert first.result().offers[0].pinned_share == 70
    assert second.result().offers[0].pinned_share == 60
    assert fake.offers_sent(50)[0]["share"] == 60
    assert await pins(session_factory) == {1: 60}


@pytest.mark.parametrize(
    ("draft", "expected_pins", "expected_sent"),
    [
        ([offer(1, 0, True), offer(2, 100)], {1: 0}, [(1, 0), (2, 100)]),
        ([offer(1, 100, True), offer(2, 0)], {1: 100}, [(1, 100), (2, 0)]),
        ([offer(1, 40, True), offer(2, 60, True)], {1: 40, 2: 60}, [(1, 40), (2, 60)]),
        ([offer(1, 100)], {}, [(1, 100)]),
        ([offer(1, 100, True)], {1: 100}, [(1, 100)]),
    ],
)
async def test_boundary_pins_and_small_streams_are_persisted_and_sent(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
    draft: list[dict[str, object]],
    expected_pins: dict[int, int],
    expected_sent: list[tuple[int, int]],
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, draft)

    assert response.status_code == 200
    assert await pins(session_factory) == expected_pins
    sent = fake_keitaro.offers_sent(50)
    assert [(e["offer_id"], e["share"]) for e in sent] == expected_sent


async def test_non_active_offers_keep_their_state_when_the_split_changes(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    fake_keitaro.set_offer_state(50, 1, "disabled")
    fake_keitaro.set_offer_state(50, 2, "paused")

    response = await save(client, [offer(1, 30, pinned=True), offer(2, 40), offer(3, 30)])

    assert response.status_code == 200
    sent = fake_keitaro.offers_sent(50)
    assert [(e["offer_id"], e["share"], e["state"]) for e in sent] == [
        (1, 30, "disabled"),
        (2, 40, "paused"),
        (3, 30, "active"),
    ]
    assert await pins(session_factory) == {1: 30}


async def test_failing_read_back_after_the_put_keeps_pins_and_history(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seed_stream(fake_keitaro)

    async def broken(*args: object, **kwargs: object) -> object:
        raise RuntimeError("read-back failed")

    monkeypatch.setattr("adrobot.services.stream_save.stream_states", broken)

    with pytest.raises(RuntimeError):
        await save(client, [offer(1, 100, pinned=True)], removed=[2])

    assert "PUT streams/50" in fake_keitaro.calls
    assert await pins(session_factory) == {1: 100}
    assert await history(session_factory) == {2}


async def test_oversize_lists_are_422(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [], removed=list(range(1, 502)))

    assert response.status_code == 422
    assert "PUT streams/50" not in fake_keitaro.calls


@pytest.mark.parametrize(
    ("stored_pins", "draft", "expected_pins"),
    [
        pytest.param(
            {1: 50, 2: 50, 9: 10}, [offer(1, 100)], {}, id="unpinned-dropped-and-gone-from-keitaro"
        ),
        pytest.param(
            {1: 50, 9: 10},
            [offer(1, 50, pinned=True), offer(2, 50)],
            {1: 50},
            id="gone-from-keitaro-only",
        ),
    ],
)
async def test_pins_of_unpinned_dropped_or_vanished_offers_are_deleted(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
    stored_pins: dict[int, int],
    draft: list[dict[str, object]],
    expected_pins: dict[int, int],
) -> None:
    seed_stream(fake_keitaro)
    await seed(
        session_factory,
        *(StreamOfferPin(stream_id=50, offer_id=o, share=s) for o, s in stored_pins.items()),
    )

    response = await save(client, draft)

    assert response.status_code == 200
    assert await pins(session_factory) == expected_pins


async def test_removal_writes_history_and_the_removed_offer_is_listed(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 100)], removed=[2])

    assert [r["offer_id"] for r in response.json()["removed"]] == [2]
    assert await history(session_factory) == {2}
    reread = await client.get("/api/campaigns/5")
    assert [r["offer_id"] for r in reread.json()["streams"][0]["removed"]] == [2]


async def test_bringing_a_removed_offer_back_clears_its_history(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await save(client, [offer(1, 100)], removed=[2])

    response = await save(client, [offer(1, 50), offer(2, 50)])

    assert response.json()["removed"] == []
    assert await history(session_factory) == set()
    reread = await client.get("/api/campaigns/5")
    assert reread.json()["streams"][0]["removed"] == []


async def test_removed_completely_deletes_the_history_row(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await seed(session_factory, RemovedOffer(stream_id=50, offer_id=7, removed_at=NOW))

    response = await save(client, [offer(1, 100)], removed=[2], removed_completely=[7])

    assert response.status_code == 200
    assert await history(session_factory) == {2}


async def test_removed_completely_beats_removed_for_the_same_id(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await seed(session_factory, RemovedOffer(stream_id=50, offer_id=2, removed_at=NOW))

    response = await save(client, [offer(1, 100)], removed=[2], removed_completely=[2])

    assert response.status_code == 200
    assert response.json()["removed"] == []
    assert await history(session_factory) == set()


async def test_repeated_removal_keeps_removed_at_and_origin_and_takes_the_new_pin(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await seed(
        session_factory,
        RemovedOffer(stream_id=50, offer_id=2, removed_at=NOW, origin="keitaro", pinned_share=10),
    )

    response = await save(client, [offer(1, 100)], removed=[gone(2, 25)])

    assert response.status_code == 200
    assert await history_rows(session_factory) == {2: (NOW, "keitaro", 25)}


async def test_removing_a_pinned_offer_stores_its_share(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 100)], removed=[gone(2, 30)])

    assert response.status_code == 200
    assert response.json()["removed"][0]["pinned_share"] == 30
    rows = await history_rows(session_factory)
    assert [(k, v[1:]) for k, v in rows.items()] == [(2, ("editor", 30))]


async def test_removing_an_unpinned_offer_stores_null(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 100)], removed=[gone(2)])

    assert response.json()["removed"][0]["pinned_share"] is None
    assert {k: v[2] for k, v in (await history_rows(session_factory)).items()} == {2: None}


async def test_a_pinned_share_of_zero_is_kept_not_taken_for_unpinned(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)

    await save(client, [offer(1, 100)], removed=[gone(2, 0)])

    assert {k: v[2] for k, v in (await history_rows(session_factory)).items()} == {2: 0}


@pytest.mark.parametrize("pinned_share", [-1, 101])
async def test_a_removed_pinned_share_outside_0_to_100_is_a_schema_422(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
    pinned_share: int,
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 100)], removed=[gone(2, pinned_share)])

    assert response.status_code == 422
    assert response.json()["fields"]
    assert fake_keitaro.calls == []
    assert await history(session_factory) == set()


async def test_a_bare_id_in_removed_is_422(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    seed_stream(fake_keitaro)

    response = await client.put(URL, json={"offers": [offer(1, 100)], "removed": [2]})

    assert response.status_code == 422


async def test_removing_an_offer_the_stream_never_had_is_422(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 100)], removed=[2, 8])

    assert response.status_code == 422
    assert "[8]" in response.json()["error"]
    assert "PUT streams/50" not in fake_keitaro.calls
    assert await history(session_factory) == set()


async def test_stream_that_is_not_landings_is_404_and_not_saved(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50, offers=[(1, 100)], schema="redirect")

    response = await save(client, [offer(1, 100)])

    assert response.status_code == 404
    assert "PUT streams/50" not in fake_keitaro.calls


async def test_removed_id_missing_from_the_stream_but_known_to_keitaro_is_recorded(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50, offers=[(1, 100)])
    fake_keitaro.lists["offers"] = [{"id": 2, "name": "Two", "state": "active", "country": ["CL"]}]

    response = await save(client, [offer(1, 100)], removed=[2])

    assert response.status_code == 200
    assert [r["offer_id"] for r in response.json()["removed"]] == [2]
    assert await history(session_factory) == {2}


async def test_removed_ids_in_the_stream_do_not_query_offers(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    seed_stream(fake_keitaro)

    await save(client, [offer(1, 100)], removed=[2])

    assert "GET offers" not in fake_keitaro.calls


async def test_offers_lookup_failure_is_502_with_step(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    seed_stream(fake_keitaro)
    fake_keitaro.failures["GET offers"] = 500

    response = await save(client, [offer(1, 100)], removed=[8])

    assert response.status_code == 502
    assert response.json()["step"] == "read_offers"
    assert "PUT streams/50" not in fake_keitaro.calls


async def test_key_collision_with_a_concurrent_save_is_409_and_not_persisted(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seed_stream(fake_keitaro)

    async def collide(self: AsyncSession) -> None:
        raise IntegrityError("INSERT", {}, Exception("UNIQUE constraint failed"))

    monkeypatch.setattr(AsyncSession, "commit", collide)

    response = await save(client, [offer(1, 100, pinned=True)], removed=[2])

    assert response.status_code == 409
    monkeypatch.undo()
    assert await pins(session_factory) == {}
    assert await history(session_factory) == set()


async def test_emptying_the_stream_is_valid(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [], removed=[1, 2])

    assert response.status_code == 200
    assert response.json()["offers"] == []
    assert [r["offer_id"] for r in response.json()["removed"]] == [2, 1]


async def test_invalid_drafts_are_422_and_touch_nothing(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    response = await save(client, [offer(1, 60, pinned=True), offer(2, 30)])

    assert response.status_code == 422
    assert "total 100, got 90" in response.json()["error"]
    assert "PUT streams/50" not in fake_keitaro.calls
    assert await pins(session_factory) == {}


async def test_share_outside_0_to_100_is_a_schema_422_with_fields(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    drafts = [
        [offer(1, 101, pinned=True), offer(2, -1)],
        [offer(1, 150, pinned=True)],
        [offer(1, -5, pinned=True), offer(2, 105)],
    ]

    for draft in drafts:
        response = await save(client, draft)
        assert response.status_code == 422, draft
        assert response.json()["fields"], draft

    assert fake_keitaro.calls == []
    assert await pins(session_factory) == {}


async def test_duplicate_offer_is_409(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 50), offer(1, 50)])

    assert response.status_code == 409
    assert "PUT streams/50" not in fake_keitaro.calls


async def test_offer_both_kept_and_removed_is_422(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    seed_stream(fake_keitaro)

    response = await save(client, [offer(1, 100)], removed=[1])

    assert response.status_code == 422


async def test_malformed_body_is_422(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    response = await client.put(URL, json={"offers": [{"offer_id": 1}]})

    assert response.status_code == 422
    assert response.json()["fields"]


async def test_unknown_stream_is_404(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    response = await save(client, [offer(1, 100)])

    assert response.status_code == 404
    assert "PUT streams/50" not in fake_keitaro.calls


async def test_keitaro_put_failure_is_502_with_step_and_persists_nothing(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    seed_stream(fake_keitaro)
    await seed(
        session_factory,
        StreamOfferPin(stream_id=50, offer_id=2, share=50),
        RemovedOffer(stream_id=50, offer_id=7, removed_at=NOW),
    )
    fake_keitaro.failures["PUT streams/50"] = 500

    response = await save(client, [offer(1, 100, pinned=True)], removed=[2], removed_completely=[7])

    assert response.status_code == 502
    assert response.json()["step"] == "update_stream"
    assert await pins(session_factory) == {2: 50}
    assert await history(session_factory) == {7}


async def test_keitaro_read_failure_is_502_with_step(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    seed_stream(fake_keitaro)
    fake_keitaro.failures["GET streams/50"] = 500

    response = await save(client, [offer(1, 100)])

    assert response.status_code == 502
    assert response.json()["step"] == "read_stream"
