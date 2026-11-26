import pytest

from adrobot.errors import ConflictError, InvalidInputError
from adrobot.services.shares import DraftOffer, split_shares, validate_draft

NONE = None


@pytest.mark.parametrize(
    ("pins", "expected"),
    [
        ([], []),
        ([NONE], [100]),
        ([NONE, NONE], [50, 50]),
        ([NONE] * 3, [34, 33, 33]),
        ([NONE] * 4, [25, 25, 25, 25]),
        ([NONE] * 5, [20, 20, 20, 20, 20]),
        ([NONE] * 6, [17, 17, 17, 17, 16, 16]),
        ([NONE] * 7, [15, 15, 14, 14, 14, 14, 14]),
        ([50, NONE, NONE, NONE], [50, 17, 17, 16]),
        ([NONE, 30, NONE], [35, 30, 35]),
        ([NONE, 33, NONE, NONE], [23, 33, 22, 22]),
        ([60, 40], [60, 40]),
        ([100, NONE], [100, 0]),
        ([0, NONE, NONE], [0, 50, 50]),
        ([70, NONE], [70, 30]),
        ([50], [50]),
        ([60, 60], [60, 60]),
        ([80, 50, NONE, NONE], [80, 50, 0, 0]),
    ],
)
def test_split_shares_reference_cases(pins: list[int | None], expected: list[int]) -> None:
    assert split_shares(pins) == expected


def test_split_gives_remainder_to_the_first_unpinned_offers_only() -> None:
    assert split_shares([NONE, 1, NONE, NONE]) == [33, 1, 33, 33]
    assert split_shares([NONE, 2, NONE, NONE]) == [33, 2, 33, 32]


def offers(*shares: int, pinned: tuple[int, ...] = ()) -> list[DraftOffer]:
    return [DraftOffer(100 + i, share, i in pinned) for i, share in enumerate(shares)]


def test_valid_drafts_pass() -> None:
    validate_draft([])
    validate_draft(offers(100))
    validate_draft(offers(34, 33, 33))
    validate_draft(offers(60, 40, pinned=(0, 1)))
    validate_draft(offers(0, 100))


def test_a_duplicate_offer_is_a_conflict_naming_it() -> None:
    draft = [DraftOffer(7, 50, False), DraftOffer(7, 50, False)]

    with pytest.raises(ConflictError, match=r"\[7\]"):
        validate_draft(draft)


def test_a_total_below_100_is_invalid_and_reports_both_totals() -> None:
    with pytest.raises(InvalidInputError, match=r"total 100, got 90.*pinned shares total 90"):
        validate_draft(offers(50, 40, pinned=(0, 1)))


def test_a_total_above_100_is_invalid() -> None:
    with pytest.raises(InvalidInputError, match="got 120"):
        validate_draft(offers(60, 60, pinned=(0, 1)))
