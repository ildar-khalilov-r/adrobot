import asyncio
import copy
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.api.schemas import CreateCampaignRequest
from adrobot.config import Settings
from adrobot.keitaro.client import KeitaroClient, build_http_client
from adrobot.models import CreatedCampaign, StreamObservation, StreamOfferPin, StreamSeenOffer
from adrobot.services.creator import create_campaign
from tests.support import FakeKeitaro, make_client, seed

GEO = {"geo": "DE", "url": "https://google.com"}
OFFER = {"offer_id": 18001, "share": 100, "pinned": False}
OFFER_STREAM = {"offers": [OFFER]}
VALID: dict[str, object] = {
    "name": "Spring",
    "domain_id": 1813,
    "group_id": 10332,
    "traffic_source_id": 836,
    "geo_stream": GEO,
    "offer_stream": OFFER_STREAM,
}


def _draft_offers(count: int) -> list[dict[str, int | bool]]:
    return [
        {"offer_id": offer_id, "share": 1 if offer_id <= 100 else 0, "pinned": False}
        for offer_id in range(1, count + 1)
    ]


def _with(**changes: object) -> dict[str, object]:
    return {**copy.deepcopy(VALID), **changes}


async def saved_rows(session_factory: async_sessionmaker[AsyncSession]) -> list[CreatedCampaign]:
    async with session_factory() as session:
        return list((await session.scalars(select(CreatedCampaign))).all())


async def offer_metadata(
    session_factory: async_sessionmaker[AsyncSession],
) -> tuple[set[tuple[int, int]], set[tuple[int, int, int]]]:
    async with session_factory() as session:
        seen = (await session.scalars(select(StreamSeenOffer))).all()
        pins = (await session.scalars(select(StreamOfferPin))).all()
    return (
        {(row.stream_id, row.offer_id) for row in seen},
        {(row.stream_id, row.offer_id, row.share) for row in pins},
    )


async def observed_stream_ids(session_factory: async_sessionmaker[AsyncSession]) -> set[int]:
    async with session_factory() as session:
        return set((await session.scalars(select(StreamObservation.stream_id))).all())


async def test_create_makes_campaign_then_geo_stream_then_offer_stream(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    url = "https://example.test/path?example=1"
    response = await client.post(
        "/api/campaigns",
        json=_with(
            geo_stream={**GEO, "url": url},
            offer_stream={
                "offers": [
                    {"offer_id": 18002, "share": 27, "pinned": True},
                    {"offer_id": 18003, "share": 73, "pinned": False},
                ]
            },
        ),
    )

    assert response.status_code == 201
    assert response.json() == {
        "campaign_id": FakeKeitaro.CAMPAIGN_ID,
        "name": "Spring",
        "geo_stream_id": FakeKeitaro.GEO_STREAM_ID,
        "offer_stream_id": FakeKeitaro.OFFER_STREAM_ID,
    }
    assert fake_keitaro.calls == ["campaign", "geo_stream", "offer_stream"]
    assert fake_keitaro.bodies["campaign"] == {
        "name": "Spring",
        "domain_id": 1813,
        "group_id": 10332,
        "traffic_source_id": 836,
    }
    assert fake_keitaro.bodies["geo_stream"] == {
        "campaign_id": FakeKeitaro.CAMPAIGN_ID,
        "name": "Geo DE",
        "type": "regular",
        "schema": "redirect",
        "action_type": "http",
        "action_payload": url,
        "filters": [{"name": "country", "mode": "accept", "payload": ["DE"]}],
    }
    assert fake_keitaro.bodies["offer_stream"] == {
        "campaign_id": FakeKeitaro.CAMPAIGN_ID,
        "name": "Offers",
        "type": "default",
        "schema": "landings",
        "offers": [
            {"offer_id": 18002, "share": 27, "state": "active"},
            {"offer_id": 18003, "share": 73, "state": "active"},
        ],
    }

    stream_id = FakeKeitaro.OFFER_STREAM_ID
    assert await offer_metadata(session_factory) == (
        {(stream_id, 18002), (stream_id, 18003)},
        {(stream_id, 18002, 27)},
    )
    assert await observed_stream_ids(session_factory) == {stream_id}
    (row,) = await saved_rows(session_factory)
    assert row.keitaro_campaign_id == FakeKeitaro.CAMPAIGN_ID
    # NOTE: SQLite hands back the stored UTC instant without its tzinfo.
    assert abs(datetime.now(UTC) - row.created_at.replace(tzinfo=UTC)) < timedelta(minutes=1)
    assert fake_keitaro.deleted_campaign_ids == []


async def test_creation_accepts_500_offers_in_the_offer_stream(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    response = await client.post(
        "/api/campaigns", json=_with(offer_stream={"offers": _draft_offers(500)})
    )

    assert response.status_code == 201
    assert fake_keitaro.calls == ["campaign", "geo_stream", "offer_stream"]
    assert fake_keitaro.bodies["offer_stream"]["offers"] == [
        {"offer_id": offer_id, "share": 1 if offer_id <= 100 else 0, "state": "active"}
        for offer_id in range(1, 501)
    ]
    assert await offer_metadata(session_factory) == (
        {(FakeKeitaro.OFFER_STREAM_ID, offer_id) for offer_id in range(1, 501)},
        set(),
    )
    (row,) = await saved_rows(session_factory)
    assert row.keitaro_campaign_id == FakeKeitaro.CAMPAIGN_ID


@pytest.mark.parametrize(
    ("failed_call", "expected_calls", "rolled_back"),
    [
        ("campaign", ["campaign"], False),
        ("geo_stream", ["campaign", "geo_stream", "delete_campaign"], True),
        ("offer_stream", ["campaign", "geo_stream", "offer_stream", "delete_campaign"], True),
    ],
)
async def test_failed_step_is_named_and_leaves_nothing_behind(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
    failed_call: str,
    expected_calls: list[str],
    rolled_back: bool,
) -> None:
    fake_keitaro.failures[failed_call] = 400

    response = await client.post("/api/campaigns", json=VALID)

    assert response.status_code == 502
    body = response.json()
    assert body["step"] == failed_call
    assert f"{failed_call} refused" in body["error"]
    assert fake_keitaro.calls == expected_calls
    assert fake_keitaro.deleted_campaign_ids == ([FakeKeitaro.CAMPAIGN_ID] if rolled_back else [])
    assert fake_keitaro.campaigns == {}
    assert fake_keitaro.streams == {}
    assert await saved_rows(session_factory) == []
    assert await offer_metadata(session_factory) == (set(), set())


async def test_failed_rollback_is_reported_with_the_orphaned_campaign(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.failures["geo_stream"] = 400
    fake_keitaro.failures["delete_campaign"] = 500

    response = await client.post("/api/campaigns", json=VALID)

    assert response.status_code == 502
    body = response.json()
    assert body["step"] == "geo_stream"
    assert f"campaign {FakeKeitaro.CAMPAIGN_ID} may remain in Keitaro" in body["error"]
    assert await saved_rows(session_factory) == []


async def test_unparseable_campaign_answer_says_the_campaign_may_exist(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.malformed.add("campaign")

    response = await client.post("/api/campaigns", json=VALID)

    assert response.status_code == 502
    body = response.json()
    assert body["step"] == "campaign"
    assert "may exist in Keitaro under the name 'Spring'" in body["error"]
    assert fake_keitaro.calls == ["campaign"]
    assert await saved_rows(session_factory) == []


async def test_refused_campaign_is_not_reported_as_possibly_existing(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    fake_keitaro.failures["campaign"] = 400

    response = await client.post("/api/campaigns", json=VALID)

    assert "may exist" not in response.json()["error"]


async def test_cancelled_request_still_finishes_the_rollback_delete(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings
) -> None:
    fake = FakeKeitaro()
    fake.failures["geo_stream"] = 400
    delete_started = asyncio.Event()
    release_delete = asyncio.Event()
    delete_finished = asyncio.Event()

    async def handler(request: httpx.Request) -> httpx.Response:
        response = fake.handle(request)
        if request.method == "DELETE":
            delete_started.set()
            await release_delete.wait()
            delete_finished.set()
        return response

    keitaro = KeitaroClient(build_http_client(settings, transport=httpx.MockTransport(handler)))
    async with session_factory() as session:
        spec = CreateCampaignRequest.model_validate(VALID).to_spec()
        creation = asyncio.create_task(create_campaign(session, keitaro, spec))
        await delete_started.wait()
        creation.cancel()
        release_delete.set()
        with pytest.raises(asyncio.CancelledError):
            await creation
    await keitaro.aclose()

    assert delete_finished.is_set()
    assert fake.deleted_campaign_ids == [FakeKeitaro.CAMPAIGN_ID]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("name", ""),
        ("name", "   "),
        ("domain_id", -1),
        ("group_id", "abc"),
        ("traffic_source_id", None),
    ],
)
async def test_invalid_input_is_422_and_calls_nothing(
    client: AsyncClient, fake_keitaro: FakeKeitaro, field: str, value: object
) -> None:
    response = await client.post("/api/campaigns", json={**VALID, field: value})

    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "Request validation failed"
    assert [error["loc"] for error in body["fields"]] == [["body", field]]
    assert fake_keitaro.calls == []


@pytest.mark.parametrize("missing", ["geo_stream", "offer_stream"])
async def test_missing_and_unknown_fields_are_422(
    client: AsyncClient, fake_keitaro: FakeKeitaro, missing: str
) -> None:
    payload = {key: value for key, value in VALID.items() if key != missing}

    response = await client.post("/api/campaigns", json={**payload, "extra": 1})

    assert response.status_code == 422
    assert {tuple(error["loc"]) for error in response.json()["fields"]} == {
        ("body", missing),
        ("body", "extra"),
    }
    assert fake_keitaro.calls == []


async def test_the_old_streams_list_is_422(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    payload = {
        key: value for key, value in VALID.items() if key not in ("geo_stream", "offer_stream")
    }
    streams = [{"kind": "geo", **GEO}, {"kind": "fallback_offers", **OFFER_STREAM}]

    response = await client.post("/api/campaigns", json={**payload, "streams": streams})

    assert response.status_code == 422
    assert {tuple(error["loc"]) for error in response.json()["fields"]} == {
        ("body", "geo_stream"),
        ("body", "offer_stream"),
        ("body", "streams"),
    }
    assert fake_keitaro.calls == []


@pytest.mark.parametrize(
    ("changes", "loc"),
    [
        ({"geo_stream": None}, ["geo_stream"]),
        ({"offer_stream": None}, ["offer_stream"]),
        ({"offer_stream": {}}, ["offer_stream", "offers"]),
        ({"geo_stream": {**GEO, "geo": "de"}}, ["geo_stream", "geo"]),
        ({"geo_stream": {**GEO, "geo": "DEU"}}, ["geo_stream", "geo"]),
        ({"geo_stream": {**GEO, "geo": "D"}}, ["geo_stream", "geo"]),
        ({"geo_stream": {**GEO, "url": "ftp://example.test"}}, ["geo_stream", "url"]),
        ({"geo_stream": {**GEO, "url": "not a url"}}, ["geo_stream", "url"]),
        ({"geo_stream": {**GEO, "url": ""}}, ["geo_stream", "url"]),
        ({"geo_stream": {**GEO, "kind": "geo"}}, ["geo_stream", "kind"]),
        ({"offer_stream": {"offers": []}}, ["offer_stream", "offers"]),
        ({"offer_stream": {"offers": _draft_offers(501)}}, ["offer_stream", "offers"]),
        ({"offer_stream": {"offers": [OFFER, OFFER]}}, ["offer_stream", "offers"]),
        ({"offer_stream": {"offers": [{**OFFER, "share": 99}]}}, ["offer_stream", "offers"]),
        (
            {"offer_stream": {"offers": [{**OFFER, "share": 101}]}},
            ["offer_stream", "offers", 0, "share"],
        ),
        (
            {"offer_stream": {"offers": [{**OFFER, "share": 50.5}]}},
            ["offer_stream", "offers", 0, "share"],
        ),
        (
            {"offer_stream": {"offers": [{**OFFER, "share": True}]}},
            ["offer_stream", "offers", 0, "share"],
        ),
        (
            {"offer_stream": {"offers": [{**OFFER, "share": "100"}]}},
            ["offer_stream", "offers", 0, "share"],
        ),
        (
            {"offer_stream": {"offers": [{**OFFER, "offer_id": 0}]}},
            ["offer_stream", "offers", 0, "offer_id"],
        ),
        ({"offer_stream": {"offers": [OFFER], "geo": "DE"}}, ["offer_stream", "geo"]),
    ],
)
async def test_invalid_streams_are_422_and_call_nothing(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    changes: dict[str, object],
    loc: list[int | str],
) -> None:
    response = await client.post("/api/campaigns", json=_with(**changes))

    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "Request validation failed"
    assert [error["loc"] for error in body["fields"]] == [["body", *loc]]
    assert fake_keitaro.calls == []


async def test_name_is_trimmed(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    await client.post("/api/campaigns", json={**VALID, "name": "  Spring  "})

    assert fake_keitaro.bodies["campaign"]["name"] == "Spring"


async def test_database_failure_deletes_the_keitaro_campaign(
    session_factory: async_sessionmaker[AsyncSession], fake_keitaro: FakeKeitaro, settings: Settings
) -> None:
    keitaro, _ = make_client(settings, fake_keitaro.handle)
    await seed(
        session_factory,
        CreatedCampaign(keitaro_campaign_id=FakeKeitaro.CAMPAIGN_ID, created_at=datetime.now(UTC)),
    )

    async with session_factory() as session:
        with pytest.raises(IntegrityError):
            spec = CreateCampaignRequest.model_validate(VALID).to_spec()
            await create_campaign(session, keitaro, spec)

    assert fake_keitaro.calls == ["campaign", "geo_stream", "offer_stream", "delete_campaign"]
    assert fake_keitaro.deleted_campaign_ids == [FakeKeitaro.CAMPAIGN_ID]
    assert len(await saved_rows(session_factory)) == 1
    assert await offer_metadata(session_factory) == (set(), set())


async def test_a_failed_creation_does_not_remove_an_earlier_record(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await client.post("/api/campaigns", json=VALID)
    fake_keitaro.failures["offer_stream"] = 500

    await client.post("/api/campaigns", json=VALID)

    async with session_factory() as session:
        count = await session.scalar(select(func.count()).select_from(CreatedCampaign))
    assert count == 1
    assert fake_keitaro.deleted_campaign_ids == [FakeKeitaro.CAMPAIGN_ID]
