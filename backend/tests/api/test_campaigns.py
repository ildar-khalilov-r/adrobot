import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.config import Settings
from adrobot.keitaro.client import KeitaroClient, build_http_client
from adrobot.models import CreatedCampaign, StreamSeenOffer
from adrobot.services.creator import CampaignSpec, create_campaign
from tests.support import FakeKeitaro, make_client, seed

VALID: dict[str, Any] = {
    "name": "Spring",
    "geo": "DE",
    "offer_id": 18001,
    "domain_id": 1813,
    "group_id": 10332,
    "traffic_source_id": 836,
}


async def saved_rows(session_factory: async_sessionmaker[AsyncSession]) -> list[CreatedCampaign]:
    async with session_factory() as session:
        return list((await session.scalars(select(CreatedCampaign))).all())


async def test_create_makes_campaign_then_geo_stream_then_offer_stream(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    response = await client.post("/api/campaigns", json=VALID)

    assert response.status_code == 201
    assert response.json() == {
        "campaign_id": FakeKeitaro.CAMPAIGN_ID,
        "geo_stream_id": FakeKeitaro.GEO_STREAM_ID,
        "offer_stream_id": FakeKeitaro.OFFER_STREAM_ID,
        "name": "Spring",
    }
    assert fake_keitaro.calls == ["campaign", "geo_stream", "offer_stream"]
    assert fake_keitaro.bodies["campaign"] == {
        "name": "Spring",
        "domain_id": 1813,
        "group_id": 10332,
        "traffic_source_id": 836,
    }
    geo = fake_keitaro.bodies["geo_stream"]
    assert geo["campaign_id"] == FakeKeitaro.CAMPAIGN_ID
    assert (geo["type"], geo["schema"]) == ("regular", "redirect")
    assert (geo["action_type"], geo["action_payload"]) == ("http", "https://google.com")
    assert geo["filters"] == [{"name": "country", "mode": "accept", "payload": ["DE"]}]
    offers = fake_keitaro.bodies["offer_stream"]
    assert (offers["type"], offers["schema"]) == ("default", "landings")
    assert offers["offers"] == [{"offer_id": 18001, "share": 100, "state": "active"}]

    async with session_factory() as session:
        seen = (await session.scalars(select(StreamSeenOffer))).all()
    assert [(s.stream_id, s.offer_id) for s in seen] == [(FakeKeitaro.OFFER_STREAM_ID, 18001)]

    (row,) = await saved_rows(session_factory)
    assert row.keitaro_campaign_id == FakeKeitaro.CAMPAIGN_ID
    # NOTE: SQLite hands back the stored UTC instant without its tzinfo.
    assert abs(datetime.now(UTC) - row.created_at.replace(tzinfo=UTC)) < timedelta(minutes=1)
    assert fake_keitaro.deleted_campaign_ids == []


@pytest.mark.parametrize(
    ("step", "expected_calls", "deleted"),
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
    step: str,
    expected_calls: list[str],
    deleted: bool,
) -> None:
    fake_keitaro.failures[step] = 400

    response = await client.post("/api/campaigns", json=VALID)

    assert response.status_code == 502
    body = response.json()
    assert body["step"] == step
    assert step.replace("_", " ") in body["error"]
    assert f"{step} refused" in body["error"]
    assert fake_keitaro.calls == expected_calls
    assert ("delete_campaign" in fake_keitaro.calls) is deleted
    assert fake_keitaro.deleted_campaign_ids == ([FakeKeitaro.CAMPAIGN_ID] if deleted else [])
    assert await saved_rows(session_factory) == []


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
        creation = asyncio.create_task(create_campaign(session, keitaro, CampaignSpec(**VALID)))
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
        ("geo", "de"),
        ("geo", "DEU"),
        ("geo", "D"),
        ("offer_id", 0),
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


async def test_missing_and_unknown_fields_are_422(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    payload = {key: value for key, value in VALID.items() if key != "geo"}

    response = await client.post("/api/campaigns", json={**payload, "extra": 1})

    assert response.status_code == 422
    assert {tuple(error["loc"]) for error in response.json()["fields"]} == {
        ("body", "geo"),
        ("body", "extra"),
    }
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
            await create_campaign(session, keitaro, CampaignSpec(**VALID))

    assert fake_keitaro.calls == ["campaign", "geo_stream", "offer_stream", "delete_campaign"]
    assert fake_keitaro.deleted_campaign_ids == [FakeKeitaro.CAMPAIGN_ID]
    assert len(await saved_rows(session_factory)) == 1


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
