from typing import Annotated

import pytest
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.api.dependencies import get_session
from adrobot.errors import (
    ConflictError,
    DomainError,
    InvalidInputError,
    KeitaroBlockedError,
    KeitaroError,
    NotFoundError,
)


@pytest.fixture
def probe(app: FastAPI, client: AsyncClient) -> AsyncClient:
    # NOTE: the route decorator registers each probe; none is called by name.
    @app.get("/probe/raise/{kind}")
    async def raise_error(kind: str) -> None:  # pyright: ignore[reportUnusedFunction]
        errors: dict[str, DomainError] = {
            "missing": NotFoundError("Campaign not found"),
            "conflict": ConflictError("Offer already in stream"),
            "invalid": InvalidInputError("Shares must sum to 100"),
            "unmapped": DomainError("Unmapped"),
            "keitaro": KeitaroError("GET offers", 404, "Offer not found"),
            "blocked": KeitaroBlockedError("GET offers", 403, "blocked by Cloudflare"),
        }
        raise errors[kind]

    @app.get("/probe/number/{value}")
    async def number(value: int) -> int:  # pyright: ignore[reportUnusedFunction]
        return value

    @app.get("/probe/session")
    async def session_value(  # pyright: ignore[reportUnusedFunction]
        session: Annotated[AsyncSession, Depends(get_session)],
    ) -> int:
        return (await session.execute(text("SELECT 7"))).scalar_one()

    return client


@pytest.mark.parametrize(
    ("kind", "status", "message"),
    [
        ("missing", 404, "Campaign not found"),
        ("conflict", 409, "Offer already in stream"),
        ("invalid", 422, "Shares must sum to 100"),
    ],
)
async def test_domain_errors_map_to_status(
    probe: AsyncClient, kind: str, status: int, message: str
) -> None:
    response = await probe.get(f"/probe/raise/{kind}")

    assert response.status_code == status
    assert response.json() == {"error": message}


@pytest.mark.parametrize("kind", ["keitaro", "blocked"])
async def test_keitaro_errors_map_to_502_naming_the_endpoint(probe: AsyncClient, kind: str) -> None:
    response = await probe.get(f"/probe/raise/{kind}")

    assert response.status_code == 502
    assert "GET offers" in response.json()["error"]


async def test_unmapped_domain_error_is_generic_500(probe: AsyncClient) -> None:
    response = await probe.get("/probe/raise/unmapped")

    assert response.status_code == 500
    assert response.json() == {"error": "Internal error"}
    assert "Unmapped" not in response.text


async def test_unexpected_exception_is_generic_500(app: FastAPI) -> None:
    # NOTE: registered by the route decorator, never called by name.
    @app.get("/probe/boom")
    async def boom() -> None:  # pyright: ignore[reportUnusedFunction]
        raise RuntimeError("secret detail")

    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as http:
        response = await http.get("/probe/boom")

    assert response.status_code == 500
    assert response.json() == {"error": "Internal error"}
    assert "secret detail" not in response.text


async def test_request_validation_error_lists_fields(probe: AsyncClient) -> None:
    response = await probe.get("/probe/number/abc")

    assert response.status_code == 422
    body = response.json()
    assert body["error"] == "Request validation failed"
    assert body["fields"] == [
        {
            "loc": ["path", "value"],
            "message": "Input should be a valid integer, unable to parse string as an integer",
        }
    ]


async def test_unknown_route_is_404_error_body(client: AsyncClient) -> None:
    response = await client.get("/api/nope")

    assert response.status_code == 404
    assert response.json() == {"error": "Not Found"}


async def test_wrong_method_is_405_error_body(client: AsyncClient) -> None:
    response = await client.post("/api/health")

    assert response.status_code == 405
    assert response.json() == {"error": "Method Not Allowed"}


async def test_session_dependency_yields_a_working_session(probe: AsyncClient) -> None:
    response = await probe.get("/probe/session")

    assert response.status_code == 200
    assert response.json() == 7
