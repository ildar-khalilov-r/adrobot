import asyncio
from datetime import UTC, datetime, timedelta

import httpx
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.api.dependencies import get_keitaro_client
from adrobot.config import Settings
from adrobot.keitaro.client import KeitaroClient, build_http_client
from adrobot.models import CreatedCampaign
from adrobot.services.created_campaigns import MAX_IN_FLIGHT
from tests.support import FakeKeitaro, seed

URL = "/api/campaigns/created"
BASE = datetime(2026, 11, 1, 12, 0, tzinfo=UTC)


async def seed_created(
    session_factory: async_sessionmaker[AsyncSession], fake: FakeKeitaro, count: int
) -> None:
    """Rows 1..count, campaign `n` created `n` minutes after `BASE`, all live in Keitaro."""
    for n in range(1, count + 1):
        fake.add_campaign(n, f"Campaign {n}")
    await seed(
        session_factory,
        *(
            CreatedCampaign(keitaro_campaign_id=n, created_at=BASE + timedelta(minutes=n))
            for n in range(1, count + 1)
        ),
    )


async def test_empty_table_returns_an_empty_page(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    response = await client.get(URL)

    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "offset": 0, "limit": 20}
    assert fake_keitaro.calls == []


async def test_lists_newest_first_with_live_name_state_and_utc_timestamp(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 3)
    fake_keitaro.add_campaign(2, "Renamed", state="disabled")

    response = await client.get(URL)

    assert response.status_code == 200
    body = response.json()
    assert [item["keitaro_campaign_id"] for item in body["items"]] == [3, 2, 1]
    assert body["items"][1] == {
        "keitaro_campaign_id": 2,
        "created_at": "2026-11-01T12:02:00Z",
        "name": "Renamed",
        "state": "disabled",
        "deleted": False,
    }
    assert (body["total"], body["offset"], body["limit"]) == (3, 0, 20)


async def test_equal_timestamps_are_ordered_by_id_descending(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    for campaign_id in (10, 11):
        fake_keitaro.add_campaign(campaign_id, f"C{campaign_id}")
    await seed(
        session_factory,
        CreatedCampaign(keitaro_campaign_id=10, created_at=BASE),
        CreatedCampaign(keitaro_campaign_id=11, created_at=BASE),
    )

    response = await client.get(URL)

    assert [i["keitaro_campaign_id"] for i in response.json()["items"]] == [11, 10]


async def test_pages_by_offset_and_limit_and_reports_the_total(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 5)

    response = await client.get(URL, params={"offset": 2, "limit": 2})

    body = response.json()
    assert [item["keitaro_campaign_id"] for item in body["items"]] == [3, 2]
    assert (body["total"], body["offset"], body["limit"]) == (5, 2, 2)
    assert sorted(fake_keitaro.calls) == ["GET campaigns/2", "GET campaigns/3"]


async def test_offset_past_the_end_is_an_empty_page_with_the_total(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 2)

    response = await client.get(URL, params={"offset": 10})

    assert response.json() == {"items": [], "total": 2, "offset": 10, "limit": 20}


async def test_limit_100_is_accepted(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    response = await client.get(URL, params={"limit": 100})

    assert response.status_code == 200
    assert response.json()["limit"] == 100


async def test_bad_limit_or_offset_is_422_naming_the_field(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    for params, field in (
        ({"limit": 0}, "limit"),
        ({"limit": 101}, "limit"),
        ({"limit": "x"}, "limit"),
        ({"offset": -1}, "offset"),
        ({"offset": 99999999999999999999}, "offset"),
    ):
        response = await client.get(URL, params=params)

        assert response.status_code == 422, params
        assert response.json()["fields"][0]["loc"] == ["query", field]
    assert fake_keitaro.calls == []


async def test_a_keitaro_404_marks_only_that_row_deleted(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 3)
    del fake_keitaro.campaigns[2]

    response = await client.get(URL)

    assert response.status_code == 200
    items = {item["keitaro_campaign_id"]: item for item in response.json()["items"]}
    assert items[2]["deleted"] is True
    assert (items[2]["name"], items[2]["state"]) == (None, None)
    assert items[2]["created_at"] == "2026-11-01T12:02:00Z"
    assert (items[1]["deleted"], items[1]["name"]) == (False, "Campaign 1")
    assert (items[3]["deleted"], items[3]["name"]) == (False, "Campaign 3")


async def test_a_404_that_is_not_campaign_not_found_fails_the_page_with_502(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 3)
    fake_keitaro.failures["GET campaigns/2"] = 404

    response = await client.get(URL)

    assert response.status_code == 502
    assert "GET campaigns/2" in response.json()["error"]


async def test_a_non_404_keitaro_error_fails_the_page_with_502(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 3)
    fake_keitaro.failures["GET campaigns/2"] = 500

    response = await client.get(URL)

    assert response.status_code == 502
    assert "GET campaigns/2" in response.json()["error"]


async def test_with_several_failures_the_first_row_in_page_order_is_reported(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 4)
    fake_keitaro.failures["GET campaigns/1"] = 500
    fake_keitaro.failures["GET campaigns/3"] = 404

    response = await client.get(URL)

    assert response.status_code == 502
    assert "GET campaigns/3" in response.json()["error"]
    assert "GET campaigns/1" not in response.json()["error"]


async def test_at_most_five_keitaro_requests_are_in_flight(
    app: FastAPI,
    settings: Settings,
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    await seed_created(session_factory, fake_keitaro, 12)
    in_flight = 0
    peak = 0
    saturated = asyncio.Event()

    async def tracked(request: httpx.Request) -> httpx.Response:
        nonlocal in_flight, peak
        in_flight += 1
        peak = max(peak, in_flight)
        if in_flight == MAX_IN_FLIGHT:
            saturated.set()
        await asyncio.wait_for(saturated.wait(), timeout=5)
        in_flight -= 1
        return fake_keitaro.handle(request)

    http = build_http_client(settings, transport=httpx.MockTransport(tracked))
    app.dependency_overrides[get_keitaro_client] = lambda: KeitaroClient(http)

    response = await client.get(URL)

    await http.aclose()
    assert response.status_code == 200
    assert len(response.json()["items"]) == 12
    assert peak == MAX_IN_FLIGHT
