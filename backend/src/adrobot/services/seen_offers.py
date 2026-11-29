"""Seen offers: the offer ids each stream held when we last looked, to catch Keitaro removals."""

from collections import defaultdict
from collections.abc import Collection
from datetime import datetime

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.db import upsert_by_stream_offer
from adrobot.keitaro.models import Stream
from adrobot.models import (
    KEITARO_ORIGIN,
    RemovedOffer,
    StreamObservation,
    StreamOfferPin,
    StreamSeenOffer,
)


async def _claim_observations(
    session: AsyncSession,
    stream_ids: Collection[int],
    observed_at: datetime,
    *,
    accept_equal: bool = False,
) -> set[int]:
    """Claim all newer observations in the transaction and return their stream IDs."""
    statement = insert(StreamObservation).values(
        [{"stream_id": stream_id, "observed_at": observed_at} for stream_id in stream_ids]
    )
    previous = StreamObservation.observed_at
    incoming = statement.excluded.observed_at
    accepted = await session.scalars(
        statement.on_conflict_do_update(
            index_elements=[StreamObservation.stream_id],
            set_={"observed_at": incoming},
            where=previous <= incoming if accept_equal else previous < incoming,
        ).returning(StreamObservation.stream_id)
    )
    return set(accepted)


async def set_seen(
    session: AsyncSession, stream_id: int, offer_ids: Collection[int], seen_at: datetime
) -> None:
    """Record the offer set and observation from a completed create or save.

    IMPORTANT: a known upstream write supersedes an observation with the same timestamp.
    """
    if await _claim_observations(session, [stream_id], seen_at, accept_equal=True):
        await _replace_seen_ids(session, stream_id, offer_ids, seen_at)


async def _replace_seen_ids(
    session: AsyncSession, stream_id: int, offer_ids: Collection[int], seen_at: datetime
) -> None:
    ids = list(offer_ids)
    await session.execute(
        delete(StreamSeenOffer).where(
            StreamSeenOffer.stream_id == stream_id, StreamSeenOffer.offer_id.not_in(ids)
        )
    )
    await upsert_by_stream_offer(
        session,
        StreamSeenOffer,
        [{"stream_id": stream_id, "offer_id": offer_id, "seen_at": seen_at} for offer_id in ids],
        lambda excluded: {"seen_at": excluded.seen_at},
    )


async def reconcile_seen(
    session: AsyncSession, streams: list[Stream], fetched_at: datetime, now: datetime
) -> bool:
    """Record each offer that left a stream since we last saw it, then remember what is there now.

    NOTE: returns whether it staged an observation for the caller to commit.

    IMPORTANT: a vanished offer gets a `removed_offers` row with origin `keitaro` and `removed_at`
    set to `now`, when we noticed it. An existing row keeps its `removed_at` and `origin`; its
    `pinned_share` is filled in from the vanishing pin when there is one.

    IMPORTANT: a vanished offer's pin moves into its history row as `pinned_share` and the pin row
    is deleted, so bringing the offer back restores the pin.

    IMPORTANT: atomically claim `fetched_at` before reading the previous offer set. A newer save
    or read can supersede this snapshot even when its offer set was unchanged or empty.
    """
    if not streams:
        return False
    accepted = await _claim_observations(session, {stream.id for stream in streams}, fetched_at)
    if not accepted:
        return False
    rows = await session.execute(
        select(StreamSeenOffer.stream_id, StreamSeenOffer.offer_id).where(
            StreamSeenOffer.stream_id.in_(accepted)
        )
    )
    seen: defaultdict[int, set[int]] = defaultdict(set)
    for stream_id, offer_id in rows:
        seen[stream_id].add(offer_id)
    live = {
        stream.id: {entry.offer_id for entry in stream.offers}
        for stream in streams
        if stream.id in accepted
    }
    changed = [stream_id for stream_id, offers in live.items() if offers != seen[stream_id]]
    vanished = [
        (stream_id, offer_id)
        for stream_id in changed
        for offer_id in seen[stream_id] - live[stream_id]
    ]
    if vanished:
        pins = {
            (pin.stream_id, pin.offer_id): pin
            for pin in await session.scalars(
                select(StreamOfferPin).where(
                    StreamOfferPin.stream_id.in_({stream_id for stream_id, _ in vanished})
                )
            )
        }
        rows = [
            {
                "stream_id": stream_id,
                "offer_id": offer_id,
                "removed_at": now,
                "origin": KEITARO_ORIGIN,
                "pinned_share": pin.share if (pin := pins.get((stream_id, offer_id))) else None,
            }
            for stream_id, offer_id in vanished
        ]
        await upsert_by_stream_offer(
            session,
            RemovedOffer,
            rows,
            lambda excluded: {
                "pinned_share": func.coalesce(excluded.pinned_share, RemovedOffer.pinned_share)
            },
        )
        for stream_id, offer_id in vanished:
            if (stream_id, offer_id) in pins:
                await session.delete(pins[stream_id, offer_id])
    for stream_id in changed:
        await _replace_seen_ids(session, stream_id, live[stream_id], fetched_at)
    return True
