import pytest
from httpx import AsyncClient

from tests.support import FakeKeitaro

OFFER: dict[str, object] = {
    "id": 18001,
    "name": "18001 Detoxin",
    "state": "active",
    "country": ["ES"],
    "payout_value": 1.5,
}


@pytest.mark.parametrize(
    ("route", "keitaro_path"),
    [
        ("/api/offers", "offers"),
        ("/api/domains", "domains"),
        ("/api/groups", "groups"),
        ("/api/traffic-sources", "traffic_sources"),
    ],
)
async def test_empty_lists_are_empty_arrays(
    client: AsyncClient, fake_keitaro: FakeKeitaro, route: str, keitaro_path: str
) -> None:
    response = await client.get(route)

    assert response.status_code == 200
    assert response.json() == []
    assert fake_keitaro.calls == [f"GET {keitaro_path}"]


async def test_offers_expose_only_the_picker_fields(
    client: AsyncClient, fake_keitaro: FakeKeitaro
) -> None:
    fake_keitaro.lists["offers"] = [OFFER]

    response = await client.get("/api/offers")

    assert response.json() == [
        {"id": 18001, "name": "18001 Detoxin", "state": "active", "country": ["ES"]}
    ]


@pytest.mark.parametrize(
    ("route", "keitaro_path"),
    [
        ("/api/domains", "domains"),
        ("/api/groups", "groups"),
        ("/api/traffic-sources", "traffic_sources"),
    ],
)
async def test_options_expose_id_and_name_only(
    client: AsyncClient, fake_keitaro: FakeKeitaro, route: str, keitaro_path: str
) -> None:
    fake_keitaro.lists[keitaro_path] = [{"id": 5, "name": "FORTESTS", "token": "secret"}]

    response = await client.get(route)

    assert response.json() == [{"id": 5, "name": "FORTESTS"}]


async def test_keitaro_failure_is_502(client: AsyncClient, fake_keitaro: FakeKeitaro) -> None:
    fake_keitaro.failures["GET offers"] = 500

    response = await client.get("/api/offers")

    assert response.status_code == 502
    assert "GET offers" in response.json()["error"]
