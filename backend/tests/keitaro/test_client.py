import json

import httpx
import pytest

from adrobot.config import Settings
from adrobot.errors import KeitaroBlockedError, KeitaroError
from adrobot.keitaro.client import USER_AGENT
from adrobot.keitaro.models import (
    CampaignCreate,
    OfferEntryIn,
    StreamCreate,
    StreamFilter,
)
from tests.support import make_client

STREAM_JSON = {
    "id": 920,
    "name": "Offers",
    "campaign_id": 5,
    "position": 2,
    "state": "active",
    "type": "default",
    "schema": "landings",
    "weight": 0,
    "offers": [
        {
            "id": 1442,
            "stream_id": 920,
            "offer_id": 18001,
            "state": "active",
            "share": 100,
            "created_at": "2026-11-26 10:00:00",
            "updated_at": "2026-11-26 10:00:00",
        }
    ],
}

CAMPAIGN_JSON = {
    "id": 5,
    "name": "C",
    "state": "active",
    "group_id": 1,
    "traffic_source_id": 2,
    "domain_id": None,
    "domain": None,
    "token": "secret",
}


async def test_requests_carry_base_path_api_key_and_user_agent(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(200, json=[]))

    await client.list_offers()

    request = seen[0]
    assert request.method == "GET"
    assert str(request.url) == "https://keitaro.invalid/admin_api/v1/offers"
    assert request.headers["Api-Key"] == "test-key"
    assert request.headers["User-Agent"] == USER_AGENT


async def test_list_groups_asks_for_campaign_groups(settings: Settings) -> None:
    client, seen = make_client(
        settings, lambda _r: httpx.Response(200, json=[{"id": 10, "name": "G", "position": 0}])
    )

    groups = await client.list_groups()

    assert seen[0].url.params["type"] == "campaigns"
    assert [(g.id, g.name) for g in groups] == [(10, "G")]


async def test_list_offers_parses_and_ignores_unknown_fields(settings: Settings) -> None:
    offer = {"id": 18001, "name": "Detoxin", "state": "active", "country": ["ES"], "payout": 1.5}
    client, _ = make_client(settings, lambda _r: httpx.Response(200, json=[offer]))

    offers = await client.list_offers()

    assert [(o.id, o.name, o.country) for o in offers] == [(18001, "Detoxin", ["ES"])]


async def test_list_campaigns_passes_paging_and_allows_null_domain(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(200, json=[CAMPAIGN_JSON]))

    campaigns = await client.list_campaigns(limit=1, offset=1)

    assert dict(seen[0].url.params) == {"limit": "1", "offset": "1"}
    assert campaigns[0].domain_id is None
    assert campaigns[0].domain is None


async def test_create_campaign_posts_the_four_fields(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(200, json=CAMPAIGN_JSON))

    campaign = await client.create_campaign(
        CampaignCreate(name="C", domain_id=3, group_id=1, traffic_source_id=2)
    )

    assert campaign.id == 5
    assert seen[0].method == "POST"
    assert seen[0].url.path == "/admin_api/v1/campaigns"
    assert json.loads(seen[0].content) == {
        "name": "C",
        "domain_id": 3,
        "group_id": 1,
        "traffic_source_id": 2,
    }


async def test_create_geo_stream_sends_schema_alias_and_filter(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(200, json=STREAM_JSON))

    await client.create_stream(
        StreamCreate(
            campaign_id=5,
            name="Geo GM",
            type="regular",
            schema="redirect",
            action_type="http",
            action_payload="https://google.com",
            filters=[StreamFilter(name="country", mode="accept", payload=["GM"])],
        )
    )

    assert json.loads(seen[0].content) == {
        "campaign_id": 5,
        "name": "Geo GM",
        "type": "regular",
        "schema": "redirect",
        "action_type": "http",
        "action_payload": "https://google.com",
        "filters": [{"name": "country", "mode": "accept", "payload": ["GM"]}],
    }


async def test_create_offer_stream_sends_offers_and_parses_entries(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(200, json=STREAM_JSON))

    stream = await client.create_stream(
        StreamCreate(
            campaign_id=5,
            name="Offers",
            type="default",
            schema="landings",
            offers=[OfferEntryIn(offer_id=18001, share=100)],
        )
    )

    assert json.loads(seen[0].content)["offers"] == [
        {"offer_id": 18001, "share": 100, "state": "active"}
    ]
    assert stream.schema_ == "landings"
    assert [(o.id, o.offer_id, o.share) for o in stream.offers] == [(1442, 18001, 100)]


async def test_replace_stream_offers_puts_only_offers(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(200, json=STREAM_JSON))

    await client.replace_stream_offers(920, [OfferEntryIn(offer_id=18001, share=100)])

    assert seen[0].method == "PUT"
    assert seen[0].url.path == "/admin_api/v1/streams/920"
    assert json.loads(seen[0].content) == {
        "offers": [{"offer_id": 18001, "share": 100, "state": "active"}]
    }


async def test_replace_stream_offers_can_clear_the_list(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(200, json=STREAM_JSON))

    await client.replace_stream_offers(920, [])

    assert json.loads(seen[0].content) == {"offers": []}


async def test_list_streams_and_get_stream_use_their_paths(settings: Settings) -> None:
    client, seen = make_client(
        settings,
        lambda request: httpx.Response(
            200, json=[STREAM_JSON] if request.url.path.endswith("/streams") else STREAM_JSON
        ),
    )

    streams = await client.list_streams(5)
    stream = await client.get_stream(920)

    assert [s.id for s in streams] == [920]
    assert stream.id == 920
    assert [r.url.path for r in seen] == [
        "/admin_api/v1/campaigns/5/streams",
        "/admin_api/v1/streams/920",
    ]


async def test_delete_campaign_accepts_an_empty_success(settings: Settings) -> None:
    client, seen = make_client(settings, lambda _r: httpx.Response(204))

    await client.delete_campaign(5)

    assert seen[0].method == "DELETE"
    assert seen[0].url.path == "/admin_api/v1/campaigns/5"


async def test_error_status_carries_keitaro_message(settings: Settings) -> None:
    client, _ = make_client(
        settings, lambda _r: httpx.Response(404, json={"error": "Campaign not found"})
    )

    with pytest.raises(KeitaroError) as caught:
        await client.get_campaign(99)

    assert caught.value.status == 404
    assert caught.value.endpoint == "GET campaigns/99"
    assert caught.value.body == "Campaign not found"
    assert not isinstance(caught.value, KeitaroBlockedError)


async def test_error_with_non_json_body_keeps_a_safe_diagnostic(settings: Settings) -> None:
    client, _ = make_client(settings, lambda _r: httpx.Response(500, text="x" * 1000))

    with pytest.raises(KeitaroError) as caught:
        await client.list_offers()

    assert caught.value.status == 500
    assert caught.value.body == "No error message from Keitaro"


@pytest.mark.parametrize(
    "body", [{"token": "private-test-token"}, [{"token": "private-test-token"}]]
)
async def test_error_without_known_message_does_not_echo_campaign_body(
    settings: Settings, body: object
) -> None:
    client, _ = make_client(settings, lambda _r: httpx.Response(500, json=body))

    with pytest.raises(KeitaroError) as caught:
        await client.get_campaign_detail(5)

    assert caught.value.status == 500
    assert caught.value.endpoint == "GET campaigns/5"
    assert caught.value.body == "No error message from Keitaro"
    assert "token" not in str(caught.value)


async def test_cloudflare_block_is_a_distinct_error(settings: Settings) -> None:
    body = {"error_code": 1010, "error_name": "browser_signature_banned", "cloudflare_error": True}
    client, _ = make_client(settings, lambda _r: httpx.Response(403, json=body))

    with pytest.raises(KeitaroBlockedError) as caught:
        await client.list_offers()

    assert caught.value.status == 403


async def test_plain_403_is_not_a_block(settings: Settings) -> None:
    client, _ = make_client(settings, lambda _r: httpx.Response(403, json={"error": "Forbidden"}))

    with pytest.raises(KeitaroError) as caught:
        await client.list_offers()

    assert not isinstance(caught.value, KeitaroBlockedError)


async def test_unreachable_keitaro_is_an_error_without_status(settings: Settings) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    client, _ = make_client(settings, refuse)

    with pytest.raises(KeitaroError) as caught:
        await client.list_offers()

    assert caught.value.status is None
    assert "ConnectError" in caught.value.body


async def test_unexpected_response_shape_is_an_error(settings: Settings) -> None:
    client, _ = make_client(settings, lambda _r: httpx.Response(200, json=[{"id": 1}]))

    with pytest.raises(KeitaroError) as caught:
        await client.list_offers()

    assert caught.value.status == 200
    assert caught.value.body.startswith("unexpected response")


async def test_non_json_success_is_an_error(settings: Settings) -> None:
    client, _ = make_client(settings, lambda _r: httpx.Response(200, text="<html>"))

    with pytest.raises(KeitaroError):
        await client.list_offers()
