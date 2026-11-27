"""The editor's read side: Keitaro's streams joined with our pins and removal history."""

import asyncio
from collections.abc import Awaitable
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.errors import KeitaroError, NotFoundError
from adrobot.keitaro.client import CAMPAIGN_NOT_FOUND, KeitaroClient, is_missing_resource
from adrobot.keitaro.models import Campaign, Stream
from adrobot.models import RemovedOffer, StreamOfferPin
from adrobot.services.seen_offers import reconcile_seen

LANDINGS = "landings"


@dataclass(frozen=True)
class OfferState:
    """An offer of a stream as Keitaro holds it; `pinned_share` is set when the user pinned it."""

    offer_id: int
    share: int
    state: str
    pinned: bool
    pinned_share: int | None


@dataclass(frozen=True)
class RemovedOfferState:
    """An offer removed from a stream, in our editor or in Keitaro, and not yet brought back."""

    offer_id: int
    removed_at: datetime
    origin: str
    pinned_share: int | None


@dataclass(frozen=True)
class StreamState:
    """One `landings` stream: live offers, their pins, and its removal history (newest first)."""

    id: int
    name: str
    position: int
    state: str
    offers: list[OfferState]
    removed: list[RemovedOfferState]


@dataclass(frozen=True)
class CampaignState:
    """A campaign and its `landings` streams (D6)."""

    campaign: Campaign
    streams: list[StreamState]


async def list_campaigns(keitaro: KeitaroClient, offset: int, limit: int) -> list[Campaign]:
    """One page of Keitaro's campaigns, newest first as Keitaro orders them."""
    return await keitaro.list_campaigns(limit=limit, offset=offset)


async def get_campaign_state(
    session: AsyncSession, keitaro: KeitaroClient, campaign_id: int
) -> CampaignState:
    """Load a campaign and the editor state of each of its `landings` streams.

    NOTE: raises `NotFoundError` when Keitaro answers `Campaign not found`; any other Keitaro
    failure stays a `KeitaroError`.

    IMPORTANT: this read writes. It records offers that left a stream since we last saw it and
    commits once (D17), and only when something changed. The write is idempotent, so a repeated or
    concurrent read changes nothing.
    """
    fetched_at = datetime.now(UTC)
    async with asyncio.TaskGroup() as group:
        campaign_task = group.create_task(_keitaro_outcome(keitaro.get_campaign(campaign_id)))
        streams_task = group.create_task(_keitaro_outcome(keitaro.list_streams(campaign_id)))
    campaign = campaign_task.result()
    if isinstance(campaign, KeitaroError):
        if is_missing_resource(campaign, CAMPAIGN_NOT_FOUND):
            raise NotFoundError(f"Campaign {campaign_id} not found") from campaign
        raise campaign
    all_streams = streams_task.result()
    if isinstance(all_streams, KeitaroError):
        raise all_streams
    streams = [s for s in all_streams if s.schema_ == LANDINGS]
    if await reconcile_seen(session, streams, fetched_at, datetime.now(UTC)):
        await session.commit()
    return CampaignState(campaign, await stream_states(session, streams))


async def _keitaro_outcome[T](call: Awaitable[T]) -> T | KeitaroError:
    """Await `call`, returning its `KeitaroError` instead of raising it.

    IMPORTANT: this keeps a failure from cancelling the sibling call and from reaching the caller
    as an `ExceptionGroup`, so the caller decides which error wins.
    """
    try:
        return await call
    except KeitaroError as exc:
        return exc


async def stream_states(session: AsyncSession, streams: list[Stream]) -> list[StreamState]:
    """Join `streams` with their pins and history using two queries for all of them.

    IMPORTANT: a pin whose offer is no longer in the stream is left out (A8), and so is a history
    row whose offer is in the stream again (it was added directly in Keitaro, A7).
    """
    if not streams:
        return []
    stream_ids = [stream.id for stream in streams]
    pins = (
        await session.scalars(
            select(StreamOfferPin).where(StreamOfferPin.stream_id.in_(stream_ids))
        )
    ).all()
    removed = (
        await session.scalars(
            select(RemovedOffer)
            .where(RemovedOffer.stream_id.in_(stream_ids))
            .order_by(RemovedOffer.removed_at.desc(), RemovedOffer.offer_id.desc())
        )
    ).all()
    pinned_shares = {(pin.stream_id, pin.offer_id): pin.share for pin in pins}
    return [
        _stream_state(stream, pinned_shares, [r for r in removed if r.stream_id == stream.id])
        for stream in streams
    ]


def _stream_state(
    stream: Stream, pinned_shares: dict[tuple[int, int], int], removed: list[RemovedOffer]
) -> StreamState:
    live_ids = {entry.offer_id for entry in stream.offers}
    return StreamState(
        id=stream.id,
        name=stream.name,
        position=stream.position,
        state=stream.state,
        offers=[
            OfferState(
                offer_id=entry.offer_id,
                share=entry.share,
                state=entry.state,
                pinned=(stream.id, entry.offer_id) in pinned_shares,
                pinned_share=pinned_shares.get((stream.id, entry.offer_id)),
            )
            for entry in stream.offers
        ],
        removed=[
            RemovedOfferState(row.offer_id, row.removed_at, row.origin, row.pinned_share)
            for row in removed
            if row.offer_id not in live_ids
        ],
    )
