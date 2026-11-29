"""Shared test helpers: a Keitaro client over `httpx.MockTransport`, and a fake Keitaro."""

import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import cast

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.config import Settings
from adrobot.db import Base
from adrobot.keitaro.client import KeitaroClient, build_http_client

Handler = Callable[[httpx.Request], httpx.Response]

API_PREFIX = "/admin_api/v1/"

NOW = datetime(2026, 11, 20, 10, 0, tzinfo=UTC)


async def seed(factory: async_sessionmaker[AsyncSession], *rows: Base) -> None:
    """Persist `rows` in one committed transaction."""
    async with factory() as session:
        session.add_all(rows)
        await session.commit()


def make_client(settings: Settings, handler: Handler) -> tuple[KeitaroClient, list[httpx.Request]]:
    """A `KeitaroClient` answering through `handler`, plus the list of requests it saw."""
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    http = build_http_client(settings, transport=httpx.MockTransport(record))
    return KeitaroClient(http), seen


class FakeKeitaro:
    """A tiny in-memory Keitaro: records labelled calls and fails the ones in `failures`.

    Labels: `campaign`, `geo_stream`, `offer_stream`, `delete_campaign`, else `METHOD path`
    (so `GET campaigns/5` can be failed by label).
    """

    CAMPAIGN_ID = 77
    GEO_STREAM_ID = 101
    OFFER_STREAM_ID = 102

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.bodies: dict[str, dict[str, object]] = {}
        self.failures: dict[str, int] = {}
        self.lists: dict[str, list[dict[str, object]]] = {}
        self.deleted_campaign_ids: list[int] = []
        self.malformed: set[str] = set()
        self.campaigns: dict[int, dict[str, object]] = {}
        self.streams: dict[int, list[dict[str, object]]] = {}

    def add_campaign(self, campaign_id: int, name: str, state: str = "active") -> None:
        """Make `GET campaigns/<id>` answer with this campaign; unknown ids answer 404."""
        self.campaigns[campaign_id] = {
            "id": campaign_id,
            "name": name,
            "state": state,
            "alias": f"campaign-{campaign_id}",
            "type": "position",
            "group_id": 1,
            "group": "Test group",
            "traffic_source_id": 1,
            "domain_id": None,
            "domain": None,
            "cost_type": "CPC",
            "cost_value": "0.125",
            "cost_currency": "USD",
            "created_at": "2026-11-20 10:00:00",
            "updated_at": "2026-11-20T13:35:00+03:00",
        }

    def add_stream(
        self,
        campaign_id: int,
        stream_id: int,
        offers: list[tuple[int, int]] | None = None,
        schema: str = "landings",
        position: int = 1,
        *,
        filters: list[dict[str, object]] | None = None,
        action_type: str | None = None,
        action_payload: str | None = None,
    ) -> None:
        """Add a stream to `GET campaigns/<id>/streams`; `offers` are `(offer_id, share)` pairs."""
        entries = [
            {
                "id": stream_id * 100 + index,
                "stream_id": stream_id,
                "offer_id": offer_id,
                "state": "active",
                "share": share,
            }
            for index, (offer_id, share) in enumerate(offers or [])
        ]
        self.streams.setdefault(campaign_id, []).append(
            {
                "id": stream_id,
                "name": f"Stream {stream_id}",
                "campaign_id": campaign_id,
                "position": position,
                "state": "active",
                "type": "regular",
                "schema": schema,
                "filters": filters or [],
                "action_type": action_type,
                "action_payload": action_payload,
                "offers": entries,
            }
        )

    def set_offers(self, stream_id: int, offers: list[tuple[int, int]]) -> None:
        """Replace the offers of a stream as if the user edited it directly in Keitaro."""
        for streams in self.streams.values():
            for stream in streams:
                if stream["id"] == stream_id:
                    stream["offers"] = [
                        {
                            "id": stream_id * 100 + index,
                            "stream_id": stream_id,
                            "offer_id": offer_id,
                            "state": "active",
                            "share": share,
                        }
                        for index, (offer_id, share) in enumerate(offers)
                    ]

    def set_offer_state(self, stream_id: int, offer_id: int, state: str) -> None:
        """Set the state of one offer entry of a stream added with `add_stream`."""
        for streams in self.streams.values():
            for stream in streams:
                if stream["id"] == stream_id:
                    for entry in cast(list[dict[str, object]], stream["offers"]):
                        if entry["offer_id"] == offer_id:
                            entry["state"] = state

    def offers_sent(self, stream_id: int) -> list[dict[str, object]]:
        """The offer entries of the last `PUT streams/<id>`."""
        body = self.bodies[f"PUT streams/{stream_id}"]
        return cast(list[dict[str, object]], body["offers"])

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix(API_PREFIX)
        body: dict[str, object] = json.loads(request.content) if request.content else {}
        label = self._label(request.method, path, body)
        self.calls.append(label)
        self.bodies[label] = body
        if label in self.failures:
            return httpx.Response(self.failures[label], json={"error": f"{label} refused"})
        if label in self.malformed:
            return httpx.Response(200, json={"id": "not-a-number"})
        if label == "campaign":
            self.add_campaign(self.CAMPAIGN_ID, cast(str, body["name"]))
            campaign = self.campaigns[self.CAMPAIGN_ID]
            campaign.update(body)
            self.streams[self.CAMPAIGN_ID] = []
            return httpx.Response(200, json=campaign)
        if label in ("geo_stream", "offer_stream"):
            return httpx.Response(200, json=self._create_stream(body))
        if label == "delete_campaign":
            campaign_id = int(path.removeprefix("campaigns/"))
            self.deleted_campaign_ids.append(campaign_id)
            self.campaigns.pop(campaign_id, None)
            self.streams.pop(campaign_id, None)
            return httpx.Response(204)
        if label == "GET campaigns" and self.campaigns:
            return httpx.Response(200, json=self._campaign_page(request))
        if label.startswith("GET campaigns/") and path.endswith("/streams"):
            campaign_id = int(path.removeprefix("campaigns/").removesuffix("/streams"))
            return httpx.Response(200, json=self.streams.get(campaign_id, []))
        if label.startswith("GET campaigns/") and path.removeprefix("campaigns/").isdigit():
            campaign_id = int(path.removeprefix("campaigns/"))
            if campaign_id not in self.campaigns:
                return httpx.Response(404, json={"error": "Campaign not found"})
            return httpx.Response(200, json=self.campaigns[campaign_id])
        if path.startswith("streams/") and request.method in ("GET", "PUT"):
            return self._stream_by_id(int(path.removeprefix("streams/")), request.method, body)
        return httpx.Response(200, json=self.lists.get(path, []))

    def _stream_by_id(self, stream_id: int, method: str, body: dict[str, object]) -> httpx.Response:
        """`GET`/`PUT streams/<id>` over the streams from `add_stream`; `PUT` keeps the rest."""
        stream = next(
            (s for streams in self.streams.values() for s in streams if s["id"] == stream_id),
            None,
        )
        if stream is None:
            return httpx.Response(404, json={"error": "Stream not found"})
        if method == "PUT":
            entries = cast(list[dict[str, object]], body.get("offers") or [])
            stream["offers"] = [
                {**entry, "id": stream_id * 100 + index, "stream_id": stream_id}
                for index, entry in enumerate(entries)
            ]
        return httpx.Response(200, json=stream)

    def _campaign_page(self, request: httpx.Request) -> list[dict[str, object]]:
        """Campaigns newest id first, cut by the request's `offset` and `limit`."""
        offset = int(request.url.params.get("offset", 0))
        limit = int(request.url.params.get("limit", len(self.campaigns)))
        ordered = [self.campaigns[i] for i in sorted(self.campaigns, reverse=True)]
        return ordered[offset : offset + limit]

    @staticmethod
    def _label(method: str, path: str, body: dict[str, object]) -> str:
        if method == "POST" and path == "campaigns":
            return "campaign"
        if method == "POST" and path == "streams":
            return "geo_stream" if body.get("schema") == "redirect" else "offer_stream"
        if method == "DELETE" and path.startswith("campaigns/"):
            return "delete_campaign"
        return f"{method} {path}"

    def _create_stream(self, body: dict[str, object]) -> dict[str, object]:
        streams = self.streams[cast(int, body["campaign_id"])]
        stream_id = self.GEO_STREAM_ID + len(streams)
        entries = cast(list[dict[str, object]], body.get("offers") or [])
        offers = [
            {**entry, "id": 1000 + index, "stream_id": stream_id}
            for index, entry in enumerate(entries)
        ]
        stream = {
            **body,
            "id": stream_id,
            "position": len(streams) + 1,
            "state": "active",
            "offers": offers,
        }
        streams.append(stream)
        return stream
