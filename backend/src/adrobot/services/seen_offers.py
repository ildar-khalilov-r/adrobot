"""Seen offers: the offer ids each stream held when we last looked, to catch Keitaro removals."""

from collections import defaultdict
from collections.abc import Collection
from datetime import datetime

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.db import upsert_by_stream_offer
from adrobot.keitaro.models import Stream
from adrobot.models import KEITARO_ORIGIN, RemovedOffer, StreamOfferPin, StreamSeenOffer


async def set_seen(
    session: AsyncSession, stream_id: int, offer_ids: Collection[int], seen_at: datetime
) -> None:
    """Make the seen ids of `stream_id` equal `offer_ids`, stamped `seen_at`; never commits."""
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

    Returns whether it staged any write, so the caller commits only then.

    IMPORTANT: a vanished offer gets a `removed_offers` row with origin `keitaro` and `removed_at`
    set to `now`, when we noticed it. An existing row keeps its `removed_at` and `origin`; its
    `pinned_share` is kept, or filled in from the vanishing pin. Two concurrent reads, or an offer
    already in the history, never fail. Never commits.

    IMPORTANT: a vanished offer's pin moves into its history row as `pinned_share` and the pin row
    is deleted, so bringing the offer back restores the pin.

    IMPORTANT: `fetched_at` is when the read began fetching `streams` from Keitaro. A stream whose
    seen rows were stamped after that was saved or read by someone else meanwhile, so this view of
    it is stale and the stream is left alone until the next read.

    IMPORTANT: a stream whose seen set already equals its live set is not rewritten, so its
    `seen_at` stays as it was. That is safe because the stale check only needs a save or a create
    to move `seen_at` past a concurrent read's `fetched_at`, and both still stamp it.
    """
    if not streams:
        return False
    rows = await session.scalars(
        select(StreamSeenOffer).where(StreamSeenOffer.stream_id.in_([s.id for s in streams]))
    )
    seen: defaultdict[int, set[int]] = defaultdict(set)
    stale: set[int] = set()
    for row in rows:
        seen[row.stream_id].add(row.offer_id)
        if row.seen_at > fetched_at:
            stale.add(row.stream_id)
    live = {
        stream.id: {entry.offer_id for entry in stream.offers}
        for stream in streams
        if stream.id not in stale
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
        await set_seen(session, stream_id, live[stream_id], now)
    return bool(changed)
