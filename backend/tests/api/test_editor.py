from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.models import RemovedOffer, StreamOfferPin, StreamSeenOffer
from tests.support import NOW, FakeKeitaro, seed


async def test_lists_campaigns_newest_first_with_paging(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    for campaign_id in (1, 2, 3):
        fake_keitaro.add_campaign(campaign_id, f"C{campaign_id}")

    response = await client.get("/api/campaigns", params={"offset": 1, "limit": 2})

    assert response.status_code == 200
    assert response.json() == {
        "items": [
            {"id": 2, "name": "C2", "state": "active"},
            {"id": 1, "name": "C1", "state": "active"},
        ],
        "offset": 1,
        "limit": 2,
    }


async def test_no_campaigns_is_an_empty_page(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    response = await client.get("/api/campaigns")

    assert response.json() == {"items": [], "offset": 0, "limit": 20}


async def test_bad_paging_is_422(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    response = await client.get("/api/campaigns", params={"limit": 0})

    assert response.status_code == 422
    assert response.json()["fields"][0]["loc"] == ["query", "limit"]


async def test_created_route_is_not_shadowed_by_the_id_route(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    response = await client.get("/api/campaigns/created")

    assert response.status_code == 200
    assert "total" in response.json()


async def test_campaign_without_streams_has_an_empty_stream_list(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    fake_keitaro.add_campaign(5, "Five")

    response = await client.get("/api/campaigns/5")

    assert response.status_code == 200
    body = response.json()
    assert body["campaign"]["id"] == 5
    assert body["campaign"]["name"] == "Five"
    assert body["campaign"]["state"] == "active"
    assert body["streams"] == []


async def test_editor_returns_campaign_details_and_streams_in_position_order(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.campaigns[5].update(
        {"token": "private-test-token", "postbacks": [], "parameters": {"private": True}}
    )
    fake_keitaro.add_stream(
        5,
        51,
        offers=[(18002, 100)],
        position=2,
        filters=[{"name": "country", "mode": "accept", "payload": ["GB"]}],
    )
    fake_keitaro.add_stream(
        5,
        50,
        schema="redirect",
        action_type="http",
        action_payload="https://example.test/",
        filters=[
            {"name": "country", "mode": "accept", "payload": ["DE"], "id": 47},
            {"name": "custom", "mode": "reject", "payload": {"operator": "equals", "value": 1}},
        ],
    )

    response = await client.get("/api/campaigns/5")

    assert response.status_code == 200
    assert "token" not in response.text
    assert response.json() == {
        "campaign": {
            "id": 5,
            "name": "Five",
            "state": "active",
            "alias": "campaign-5",
            "type": "position",
            "domain": None,
            "group": "Test group",
            "group_id": 1,
            "traffic_source_id": 1,
            "domain_id": None,
            "cost_type": "CPC",
            "cost_value": "0.125",
            "cost_currency": "USD",
            "created_at": "2026-11-20T10:00:00Z",
            "updated_at": "2026-11-20T10:35:00Z",
        },
        "streams": [
            {
                "id": 50,
                "name": "Stream 50",
                "position": 1,
                "state": "active",
                "type": "regular",
                "schema": "redirect",
                "action_type": "http",
                "action_payload": "https://example.test/",
                "filters": [
                    {"name": "country", "mode": "accept", "payload": ["DE"]},
                    {
                        "name": "custom",
                        "mode": "reject",
                        "payload": {"operator": "equals", "value": 1},
                    },
                ],
                "offers": [],
                "removed": [],
            },
            {
                "id": 51,
                "name": "Stream 51",
                "position": 2,
                "state": "active",
                "type": "regular",
                "schema": "landings",
                "action_type": None,
                "action_payload": None,
                "filters": [{"name": "country", "mode": "accept", "payload": ["GB"]}],
                "offers": [
                    {
                        "offer_id": 18002,
                        "share": 100,
                        "state": "active",
                        "pinned": False,
                        "pinned_share": None,
                    }
                ],
                "removed": [],
            },
        ],
    }


async def test_read_only_stream_does_not_reconcile_or_expose_offer_metadata(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50, offers=[(1, 100)], schema="redirect")
    await seed(
        session_factory,
        StreamSeenOffer(stream_id=50, offer_id=2, seen_at=NOW),
        StreamOfferPin(stream_id=50, offer_id=2, share=70),
        RemovedOffer(stream_id=50, offer_id=3, removed_at=NOW),
    )

    response = await client.get("/api/campaigns/5")

    assert response.status_code == 200
    (stream,) = response.json()["streams"]
    assert stream["schema"] == "redirect"
    assert stream["offers"] == []
    assert stream["removed"] == []
    async with session_factory() as session:
        assert [
            (r.offer_id, r.seen_at) for r in await session.scalars(select(StreamSeenOffer))
        ] == [(2, NOW)]
        assert [(r.offer_id, r.share) for r in await session.scalars(select(StreamOfferPin))] == [
            (2, 70)
        ]
        assert [r.offer_id for r in await session.scalars(select(RemovedOffer))] == [3]


async def test_malformed_campaign_response_does_not_disclose_token(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    campaign = fake_keitaro.campaigns[5]
    campaign.pop("alias")
    campaign["token"] = "private-test-token"

    response = await client.get("/api/campaigns/5")

    assert response.status_code == 502
    assert "alias: missing" in response.json()["error"]
    assert "token" not in response.text


async def test_campaign_with_one_stream_shows_its_offers_unpinned(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50, offers=[(18001, 50), (18002, 50)])

    response = await client.get("/api/campaigns/5")

    stream = response.json()["streams"][0]
    assert (stream["id"], stream["name"], stream["position"], stream["state"]) == (
        50,
        "Stream 50",
        1,
        "active",
    )
    assert stream["offers"] == [
        {"offer_id": 18001, "share": 50, "state": "active", "pinned": False, "pinned_share": None},
        {"offer_id": 18002, "share": 50, "state": "active", "pinned": False, "pinned_share": None},
    ]
    assert stream["removed"] == []


async def test_several_landings_streams_each_get_their_own_pins_and_history(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50, offers=[(1, 60), (2, 40)], position=1)
    fake_keitaro.add_stream(5, 51, schema="redirect", position=2)
    fake_keitaro.add_stream(5, 52, offers=[(1, 100)], position=3)
    await seed(
        session_factory,
        StreamOfferPin(stream_id=50, offer_id=1, share=60),
        RemovedOffer(stream_id=50, offer_id=9, removed_at=NOW),
        RemovedOffer(stream_id=52, offer_id=8, removed_at=NOW, pinned_share=35),
    )

    response = await client.get("/api/campaigns/5")

    first, read_only, second = response.json()["streams"]
    assert (first["id"], read_only["id"], second["id"]) == (50, 51, 52)
    assert read_only["offers"] == []
    assert read_only["removed"] == []
    assert [(o["offer_id"], o["pinned"], o["pinned_share"]) for o in first["offers"]] == [
        (1, True, 60),
        (2, False, None),
    ]
    assert first["removed"] == [
        {
            "offer_id": 9,
            "removed_at": "2026-11-20T10:00:00Z",
            "origin": "editor",
            "pinned_share": None,
        }
    ]
    assert second["offers"][0]["pinned"] is False
    assert [(r["offer_id"], r["pinned_share"]) for r in second["removed"]] == [(8, 35)]


async def test_removed_offers_are_newest_first(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50)
    await seed(
        session_factory,
        RemovedOffer(stream_id=50, offer_id=1, removed_at=NOW.replace(hour=9)),
        RemovedOffer(stream_id=50, offer_id=2, removed_at=NOW.replace(hour=11)),
        RemovedOffer(stream_id=50, offer_id=3, removed_at=NOW.replace(hour=11)),
    )

    response = await client.get("/api/campaigns/5")

    assert [r["offer_id"] for r in response.json()["streams"][0]["removed"]] == [3, 2, 1]


async def test_a_stale_pin_is_left_out_and_a_live_offer_is_not_in_the_history(
    client: AsyncClient,
    fake_keitaro: FakeKeitaro,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.add_stream(5, 50, offers=[(1, 100)])
    await seed(
        session_factory,
        StreamOfferPin(stream_id=50, offer_id=77, share=30),
        RemovedOffer(stream_id=50, offer_id=1, removed_at=NOW),
    )

    stream = (await client.get("/api/campaigns/5")).json()["streams"][0]

    assert [(o["offer_id"], o["pinned"]) for o in stream["offers"]] == [(1, False)]
    assert stream["removed"] == []


async def test_missing_campaign_is_404(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    response = await client.get("/api/campaigns/999")

    assert response.status_code == 404
    assert "999" in response.json()["error"]


async def test_a_keitaro_failure_is_502(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    fake_keitaro.add_campaign(5, "Five")
    fake_keitaro.failures["GET campaigns/5/streams"] = 500

    response = await client.get("/api/campaigns/5")

    assert response.status_code == 502


async def test_a_non_numeric_id_is_422(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    response = await client.get("/api/campaigns/abc")

    assert response.status_code == 422
    assert response.json()["fields"][0]["loc"] == ["path", "campaign_id"]
