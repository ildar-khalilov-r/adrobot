"""The share rule (`plans/plan.md` D3) and the draft validator (D4); pure, no I/O.

NOTE: the phase 4 frontend keeps a twin of `split_shares`; `tests/services/test_shares.py` holds the
reference cases both sides must agree on.
"""

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass

from adrobot.errors import ConflictError, InvalidInputError

TOTAL_SHARE = 100


@dataclass(frozen=True)
class DraftOffer:
    """One offer of a draft: its share and whether the user pinned it."""

    offer_id: int
    share: int
    pinned: bool


def split_shares(pins: Sequence[int | None]) -> list[int]:
    """Give every offer its share: a pin keeps its value, the rest split evenly (D3).

    NOTE: `pins[i]` is offer i's pinned value, or None when it is unpinned. Unpinned offers divide
    `100 - pinned total` evenly and the first `remainder` of them get one extra.

    IMPORTANT: pins totalling more than 100 leave nothing to split, so unpinned offers get 0;
    `validate_draft` is what rejects such a draft.
    """
    pinned_total = sum(pin for pin in pins if pin is not None)
    unpinned_count = sum(1 for pin in pins if pin is None)
    if unpinned_count == 0:
        return [pin for pin in pins if pin is not None]
    base, remainder = divmod(max(TOTAL_SHARE - pinned_total, 0), unpinned_count)
    shares: list[int] = []
    unpinned_seen = 0
    for pin in pins:
        if pin is not None:
            shares.append(pin)
            continue
        shares.append(base + (1 if unpinned_seen < remainder else 0))
        unpinned_seen += 1
    return shares


def validate_draft(offers: Sequence[DraftOffer]) -> None:
    """Reject a draft that breaks a D4 rule; the message names the rule.

    NOTE: raises `ConflictError` for a duplicate offer (A2) and `InvalidInputError` for a total
    other than 100; an empty draft is valid (A3). The 0-100 range of each share is the request
    schema's rule (`DraftOfferIn`), not repeated here.

    IMPORTANT: the backend never re-splits; it checks what the client computed.
    """
    duplicates = sorted(
        id_ for id_, count in Counter(o.offer_id for o in offers).items() if count > 1
    )
    if duplicates:
        raise ConflictError(f"Offer appears more than once in the stream: {duplicates}")
    if not offers:
        return
    total = sum(o.share for o in offers)
    if total != TOTAL_SHARE:
        pinned_total = sum(o.share for o in offers if o.pinned)
        raise InvalidInputError(
            f"Shares must total {TOTAL_SHARE}, got {total} (pinned shares total {pinned_total})"
        )
