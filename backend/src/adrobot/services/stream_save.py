"""The editor's write side: validate a draft, save it to Keitaro, stage pins and history, commit."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from adrobot.db import upsert_by_stream_offer
from adrobot.errors import (
    ConflictError,
    InvalidInputError,
    KeitaroError,
    NotFoundError,
    StreamSaveError,
)
from adrobot.keitaro.client import STREAM_NOT_FOUND, KeitaroClient, is_missing_resource
from adrobot.keitaro.models import OfferEntryIn, Stream
from adrobot.models import EDITOR_ORIGIN, RemovedOffer, StreamOfferPin
from adrobot.services.editor import LANDINGS, StreamState, stream_states
from adrobot.services.seen_offers import set_seen
from adrobot.services.shares import DraftOffer, validate_draft

NEW_OFFER_STATE = "active"


@dataclass(frozen=True)
class RemovedDraftOffer:
    """An offer taken out in a draft, with the share it was pinned at then (None if unpinned)."""

    offer_id: int
    pinned_share: int | None


@dataclass(frozen=True)
class StreamDraft:
    """The full desired offer list of a stream plus the history the user changed."""

    offers: Sequence[DraftOffer]
    removed: Sequence[RemovedDraftOffer]
    removed_completely: Sequence[int]

    @property
    def live_ids(self) -> set[int]:
        return {offer.offer_id for offer in self.offers}

    @property
    def removed_ids(self) -> set[int]:
        return {offer.offer_id for offer in self.removed}


def build_entries(draft: Sequence[DraftOffer], current: Stream) -> list[OfferEntryIn]:
    """The offer entries of the Keitaro `PUT`, the one place its body is decided.

    IMPORTANT: an offer already in the stream keeps its state (A4 applies to new offers only).
    Entries are sent without their Keitaro `id`: Keitaro matches kept offers by `offer_id` and keeps
    their entry (`plans/plan.md` § Keitaro API shapes).
    """
    states = {entry.offer_id: entry.state for entry in current.offers}
    return [
        OfferEntryIn(
            offer_id=offer.offer_id,
            share=offer.share,
            state=states.get(offer.offer_id, NEW_OFFER_STATE),
        )
        for offer in draft
    ]


async def save_stream(
    session: AsyncSession, keitaro: KeitaroClient, stream_id: int, draft: StreamDraft
) -> StreamState:
    """Validate `draft`, save it to Keitaro, then record pins and history, and return the stream.

    NOTE: raises `ConflictError` / `InvalidInputError` for an invalid draft and `NotFoundError` for
    an unknown stream or one that is not a `landings` stream (D6), all before the Keitaro `PUT`; a
    Keitaro failure raises `StreamSaveError` and persists nothing.

    IMPORTANT: no DML runs before the `PUT`, so the SQLite write lock is never held across the
    network call (D11). The one commit (D16) follows the `PUT`; a concurrent save that wins the pin
    or history rows then raises `ConflictError` with Keitaro already updated (A10). The response is
    built after the commit, so a failing read-back cannot undo a save Keitaro already holds.
    """
    validate_draft(draft.offers)
    overlap = sorted(draft.live_ids.intersection(draft.removed_ids))
    if overlap:
        raise InvalidInputError(f"Offers cannot be both in the stream and removed: {overlap}")
    current = await _read_stream(keitaro, stream_id)
    await _check_removed_ids(keitaro, current, draft)
    try:
        saved = await keitaro.replace_stream_offers(stream_id, build_entries(draft.offers, current))
    except KeitaroError as exc:
        raise StreamSaveError("update_stream", exc) from exc
    try:
        await _stage(session, stream_id, draft)
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise ConflictError(f"Stream {stream_id} was changed by another save; retry") from exc
    [state] = await stream_states(session, [saved])
    return state


async def _check_removed_ids(keitaro: KeitaroClient, current: Stream, draft: StreamDraft) -> None:
    """Reject `removed` ids that are neither in the stream nor known to Keitaro as offers.

    IMPORTANT: an id missing from the stream but known to Keitaro is accepted, so retrying a save
    whose `PUT` Keitaro applied but whose response was lost records the history instead of 422.
    """
    absent = draft.removed_ids - {entry.offer_id for entry in current.offers}
    if not absent:
        return
    try:
        known = {offer.id for offer in await keitaro.list_offers()}
    except KeitaroError as exc:
        raise StreamSaveError("read_offers", exc) from exc
    unknown = sorted(absent - known)
    if unknown:
        raise InvalidInputError(f"Removed offers are unknown to Keitaro: {unknown}")


async def _read_stream(keitaro: KeitaroClient, stream_id: int) -> Stream:
    try:
        stream = await keitaro.get_stream(stream_id)
    except KeitaroError as exc:
        if is_missing_resource(exc, STREAM_NOT_FOUND):
            raise NotFoundError(f"Stream {stream_id} not found") from exc
        raise StreamSaveError("read_stream", exc) from exc
    if stream.schema_ != LANDINGS:
        raise NotFoundError(f"Stream {stream_id} not found")
    return stream


async def _stage(session: AsyncSession, stream_id: int, draft: StreamDraft) -> None:
    """Make pins, history and seen offers match the draft in the open transaction; never commits.

    NOTE: the seen offers become the saved list, so an offer removed here, or removed completely,
    is never taken for a removal made in Keitaro.

    IMPORTANT: a history row that already exists keeps its `removed_at` and `origin`; only its
    `pinned_share` follows the draft, which knows the pin at the moment of removal.
    """
    pinned = [offer for offer in draft.offers if offer.pinned]
    await session.execute(
        delete(StreamOfferPin).where(
            StreamOfferPin.stream_id == stream_id,
            StreamOfferPin.offer_id.not_in([offer.offer_id for offer in pinned]),
        )
    )
    await upsert_by_stream_offer(
        session,
        StreamOfferPin,
        [
            {"stream_id": stream_id, "offer_id": offer.offer_id, "share": offer.share}
            for offer in pinned
        ],
        lambda excluded: {"share": excluded.share},
    )
    cleared = draft.live_ids.union(draft.removed_completely)
    await session.execute(
        delete(RemovedOffer).where(
            RemovedOffer.stream_id == stream_id, RemovedOffer.offer_id.in_(cleared)
        )
    )
    now = datetime.now(UTC)
    removed = {offer.offer_id: offer.pinned_share for offer in draft.removed}
    await upsert_by_stream_offer(
        session,
        RemovedOffer,
        [
            {
                "stream_id": stream_id,
                "offer_id": offer_id,
                "removed_at": now,
                "origin": EDITOR_ORIGIN,
                "pinned_share": pinned_share,
            }
            for offer_id, pinned_share in removed.items()
            if offer_id not in cleared
        ],
        lambda excluded: {"pinned_share": excluded.pinned_share},
    )
    await set_seen(session, stream_id, draft.live_ids, now)
