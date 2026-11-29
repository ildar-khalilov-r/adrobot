"""Typed async client over the Keitaro Admin API (`docs/api_desc.md`)."""

from collections.abc import Callable

import httpx
from pydantic import BaseModel, TypeAdapter, ValidationError

from adrobot.config import Settings
from adrobot.errors import KeitaroBlockedError, KeitaroError
from adrobot.keitaro.models import (
    Campaign,
    CampaignCreate,
    CampaignDetail,
    NamedItem,
    Offer,
    OfferEntryIn,
    Stream,
    StreamCreate,
)

USER_AGENT = "adrobot/0.1"
TIMEOUT_SECONDS = 30.0
MAX_BODY_CHARS = 300
NOT_FOUND = 404
CAMPAIGN_NOT_FOUND = "Campaign not found"
STREAM_NOT_FOUND = "Stream not found"

_OBJECT = TypeAdapter(dict[str, object])
_LIST = TypeAdapter(list[object])


def build_http_client(
    settings: Settings, transport: httpx.AsyncBaseTransport | None = None
) -> httpx.AsyncClient:
    """Build the one `AsyncClient` carrying the base URL, `Api-Key` and `User-Agent`.

    IMPORTANT: the explicit `User-Agent` is required; Cloudflare in front of Keitaro answers 403
    to Python's default signature.
    """
    return httpx.AsyncClient(
        base_url=settings.keitaro_api,
        headers={"Api-Key": settings.keitaro_api_key, "User-Agent": USER_AGENT},
        timeout=TIMEOUT_SECONDS,
        transport=transport,
    )


def _excerpt(text: str) -> str:
    return text if len(text) <= MAX_BODY_CHARS else text[:MAX_BODY_CHARS] + "..."


def _json_object(response: httpx.Response) -> dict[str, object] | None:
    """The body as a JSON object, or None when it is anything else."""
    try:
        return _OBJECT.validate_json(response.content)
    except ValidationError:
        return None


def _is_cloudflare_block(response: httpx.Response) -> bool:
    body = _json_object(response)
    return response.status_code == 403 and body is not None and body.get("cloudflare_error") is True


def _error_text(response: httpx.Response) -> str:
    """Read the Keitaro error message without passing raw upstream data to callers."""
    body = _json_object(response)
    message = None if body is None else body.get("error")
    return _excerpt(message) if isinstance(message, str) else "No error message from Keitaro"


def is_missing_resource(error: KeitaroError, message: str) -> bool:
    """Whether `error` is Keitaro's 404 `{"error": <message>}` for a missing resource.

    IMPORTANT: a 404 with any other body (a wrong base URL or path) is not a missing resource.
    """
    return error.status == NOT_FOUND and error.body == message


class KeitaroClient:
    """One method per Keitaro endpoint the app uses; every failure raises `KeitaroError`."""

    def __init__(self, http: httpx.AsyncClient) -> None:
        self._http = http

    async def aclose(self) -> None:
        """Close the underlying HTTP client."""
        await self._http.aclose()

    async def list_offers(self) -> list[Offer]:
        """All offers; Keitaro ignores `limit` and `offset` here."""
        return await self._get_list("offers", Offer)

    async def list_domains(self) -> list[NamedItem]:
        return await self._get_list("domains", NamedItem)

    async def list_groups(self) -> list[NamedItem]:
        """Campaign groups only."""
        return await self._get_list("groups", NamedItem, params={"type": "campaigns"})

    async def list_traffic_sources(self) -> list[NamedItem]:
        return await self._get_list("traffic_sources", NamedItem)

    async def list_campaigns(
        self, limit: int | None = None, offset: int | None = None
    ) -> list[Campaign]:
        params: dict[str, str | int] = {}
        if limit is not None:
            params["limit"] = limit
        if offset is not None:
            params["offset"] = offset
        return await self._get_list("campaigns", Campaign, params=params)

    async def get_campaign(self, campaign_id: int) -> Campaign:
        return await self._request_model("GET", f"campaigns/{campaign_id}", Campaign)

    async def get_campaign_detail(self, campaign_id: int) -> CampaignDetail:
        return await self._request_model("GET", f"campaigns/{campaign_id}", CampaignDetail)

    async def create_campaign(self, campaign: CampaignCreate) -> Campaign:
        return await self._request_model("POST", "campaigns", Campaign, body=campaign)

    async def delete_campaign(self, campaign_id: int) -> None:
        """Delete a campaign together with its streams."""
        await self._send("DELETE", f"campaigns/{campaign_id}")

    async def list_streams(self, campaign_id: int) -> list[Stream]:
        """A campaign's streams, ordered by position."""
        return await self._get_list(f"campaigns/{campaign_id}/streams", Stream)

    async def get_stream(self, stream_id: int) -> Stream:
        return await self._request_model("GET", f"streams/{stream_id}", Stream)

    async def create_stream(self, stream: StreamCreate) -> Stream:
        return await self._request_model("POST", "streams", Stream, body=stream)

    async def replace_stream_offers(self, stream_id: int, offers: list[OfferEntryIn]) -> Stream:
        """Replace a stream's whole offer list; `PUT` is a partial update, other fields stay."""
        payload: dict[str, object] = {"offers": [offer.model_dump() for offer in offers]}
        return await self._request_model("PUT", f"streams/{stream_id}", Stream, json_body=payload)

    async def _get_list[T: BaseModel](
        self, path: str, model: type[T], params: dict[str, str | int] | None = None
    ) -> list[T]:
        response = await self._send("GET", path, params=params)
        return self._parse(
            response,
            path,
            lambda: [model.model_validate(i) for i in _LIST.validate_json(response.content)],
        )

    async def _request_model[T: BaseModel](
        self,
        method: str,
        path: str,
        model: type[T],
        body: BaseModel | None = None,
        json_body: dict[str, object] | None = None,
    ) -> T:
        payload = (
            json_body
            if body is None
            else body.model_dump(mode="json", by_alias=True, exclude_none=True)
        )
        response = await self._send(method, path, json_body=payload)
        return self._parse(response, path, lambda: model.model_validate_json(response.content))

    async def _send(
        self,
        method: str,
        path: str,
        params: dict[str, str | int] | None = None,
        json_body: dict[str, object] | None = None,
    ) -> httpx.Response:
        endpoint = f"{method} {path}"
        try:
            response = await self._http.request(method, path, params=params, json=json_body)
        except httpx.HTTPError as exc:
            raise KeitaroError(endpoint, None, f"{type(exc).__name__}: {exc}") from exc
        if _is_cloudflare_block(response):
            raise KeitaroBlockedError(endpoint, response.status_code, "blocked by Cloudflare")
        if response.is_error:
            raise KeitaroError(endpoint, response.status_code, _error_text(response))
        return response

    @staticmethod
    def _parse[T](response: httpx.Response, path: str, build: Callable[[], T]) -> T:
        endpoint = f"{response.request.method} {path}"
        try:
            return build()
        except ValidationError as exc:
            errors = exc.errors(include_url=False, include_context=False, include_input=False)
            issues = [
                f"{'.'.join(map(str, issue['loc'])) or 'response'}: {issue['type']}"
                for issue in errors
            ]
            raise KeitaroError(
                endpoint,
                response.status_code,
                f"unexpected response: {_excerpt(', '.join(issues))}",
            ) from None
