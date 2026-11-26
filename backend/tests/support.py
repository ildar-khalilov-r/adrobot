"""Shared test helpers: a Keitaro client over `httpx.MockTransport`, and a fake Keitaro."""

import json
from collections.abc import Callable
from typing import cast

import httpx

from adrobot.config import Settings
from adrobot.keitaro.client import KeitaroClient, build_http_client

Handler = Callable[[httpx.Request], httpx.Response]

API_PREFIX = "/admin_api/v1/"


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

    def add_campaign(self, campaign_id: int, name: str, state: str = "active") -> None:
        """Make `GET campaigns/<id>` answer with this campaign; unknown ids answer 404."""
        self.campaigns[campaign_id] = {
            "id": campaign_id,
            "name": name,
            "state": state,
            "group_id": 1,
            "traffic_source_id": 1,
            "domain_id": None,
            "domain": None,
        }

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
            campaign = {**body, "id": self.CAMPAIGN_ID, "state": "active", "domain": None}
            return httpx.Response(200, json=campaign)
        if label in ("geo_stream", "offer_stream"):
            return httpx.Response(200, json=self._stream(label, body))
        if label == "delete_campaign":
            self.deleted_campaign_ids.append(int(path.removeprefix("campaigns/")))
            return httpx.Response(204)
        if label.startswith("GET campaigns/") and path.removeprefix("campaigns/").isdigit():
            campaign_id = int(path.removeprefix("campaigns/"))
            if campaign_id not in self.campaigns:
                return httpx.Response(404, json={"error": "Campaign not found"})
            return httpx.Response(200, json=self.campaigns[campaign_id])
        return httpx.Response(200, json=self.lists.get(path, []))

    @staticmethod
    def _label(method: str, path: str, body: dict[str, object]) -> str:
        if method == "POST" and path == "campaigns":
            return "campaign"
        if method == "POST" and path == "streams":
            return "geo_stream" if body.get("schema") == "redirect" else "offer_stream"
        if method == "DELETE" and path.startswith("campaigns/"):
            return "delete_campaign"
        return f"{method} {path}"

    def _stream(self, label: str, body: dict[str, object]) -> dict[str, object]:
        stream_id = self.GEO_STREAM_ID if label == "geo_stream" else self.OFFER_STREAM_ID
        entries = cast(list[dict[str, object]], body.get("offers") or [])
        offers = [
            {**entry, "id": 1000 + index, "stream_id": stream_id}
            for index, entry in enumerate(entries)
        ]
        return {**body, "id": stream_id, "position": 1, "state": "active", "offers": offers}
