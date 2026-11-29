import { describe, expect, it } from "vitest";

import type { StreamOfferView, StreamView } from "@/api/client";
import { draftRows, draftTotal } from "@/offers/draftOffers";
import { validateShares } from "@/offers/shares";

import {
  bringBackProblem,
  createDraft,
  draftReducer,
  draftView,
  isDirty,
  pinProblem,
  removedCompletely,
  toSaveRequest,
  type Draft,
  type DraftAction,
  type SavedStream,
} from "./draft";

function offer(id: number, share: number, pin?: number): StreamOfferView {
  return {
    offer_id: id,
    share,
    state: "active",
    pinned: pin !== undefined,
    pinned_share: pin ?? null,
  };
}

function stream(
  offers: StreamOfferView[],
  removed: StreamView["removed"] = [],
): SavedStream {
  return { offers, removed };
}

const HISTORY: StreamView["removed"] = [
  {
    offer_id: 30,
    removed_at: "2026-11-02T10:00:00Z",
    origin: "editor",
    pinned_share: null,
  },
  {
    offer_id: 31,
    removed_at: "2026-11-01T10:00:00Z",
    origin: "keitaro",
    pinned_share: null,
  },
];

const PINNED_HISTORY: StreamView["removed"] = [
  {
    offer_id: 40,
    removed_at: "2026-11-03T10:00:00Z",
    origin: "editor",
    pinned_share: 30,
  },
];

function apply(draft: Draft, ...actions: DraftAction[]): Draft {
  return actions.reduce(draftReducer, draft);
}

function shares(draft: Draft): number[] {
  return draftRows(draft).map((row) => row.share);
}

function draftIssues(draft: Draft) {
  return validateShares(draftRows(draft));
}

const twoOffers = () => createDraft(stream([offer(10, 50), offer(11, 50)]));

describe("createDraft", () => {
  it("seeds offers, pins and history and starts clean", () => {
    const draft = createDraft(
      stream([offer(10, 70, 70), offer(11, 30)], HISTORY),
    );
    expect(draftRows(draft)).toEqual([
      { offerId: 10, share: 70, pinned: true },
      { offerId: 11, share: 30, pinned: false },
    ]);
    expect(draft.removed.map((entry) => entry.offerId)).toEqual([30, 31]);
    expect(isDirty(draft)).toBe(false);
    expect(draftIssues(draft)).toEqual([]);
  });

  it("is clean for an empty stream", () => {
    const draft = createDraft(stream([]));
    expect(isDirty(draft)).toBe(false);
    expect(draftIssues(draft)).toEqual([]);
  });

  it("shows Keitaro's shares until a local edit changes the draft", () => {
    const draft = createDraft(stream([offer(10, 60), offer(11, 40)]));
    expect(draftView(draft)).toEqual({
      dirty: false,
      rows: [
        { offerId: 10, share: 60, pinned: false },
        { offerId: 11, share: 40, pinned: false },
      ],
    });

    const pinned = apply(draft, { type: "pin", offerId: 10 });
    expect(isDirty(pinned)).toBe(true);
    expect(pinned.offers[0]?.pin).toBe(60);
    expect(isDirty(apply(pinned, { type: "unpin", offerId: 10 }))).toBe(false);
  });
});

describe("add", () => {
  it("appends an unpinned offer and re-splits", () => {
    const draft = apply(twoOffers(), { type: "add", offerId: 12 });
    expect(shares(draft)).toEqual([34, 33, 33]);
    expect(isDirty(draft)).toBe(true);
  });

  it("ignores an offer already in the stream (A2)", () => {
    const before = twoOffers();
    expect(apply(before, { type: "add", offerId: 10 })).toBe(before);
  });

  it("takes an offer out of the history when it is added", () => {
    const draft = apply(createDraft(stream([offer(10, 100)], HISTORY)), {
      type: "add",
      offerId: 30,
    });
    expect(draft.removed.map((entry) => entry.offerId)).toEqual([31]);
    expect(shares(draft)).toEqual([50, 50]);
  });
});

describe("remove", () => {
  it("moves the offer to the history as unsaved and re-splits", () => {
    const draft = apply(twoOffers(), { type: "remove", offerId: 10 });
    expect(shares(draft)).toEqual([100]);
    expect(draft.removed).toEqual([
      { offerId: 10, removedAt: null, origin: "editor", pinnedShare: null },
    ]);
    expect(isDirty(draft)).toBe(true);
  });

  it("puts the newest removal first", () => {
    const draft = apply(
      createDraft(stream([offer(10, 50), offer(11, 50)], HISTORY)),
      {
        type: "remove",
        offerId: 11,
      },
    );
    expect(draft.removed.map((entry) => entry.offerId)).toEqual([11, 30, 31]);
  });

  it("keeps two unsaved removals in the order they were made", () => {
    const draft = apply(
      twoOffers(),
      { type: "remove", offerId: 10 },
      { type: "remove", offerId: 11 },
    );
    expect(draft.removed.map((entry) => entry.offerId)).toEqual([10, 11]);
  });

  it("can remove every offer; an empty draft is valid (A3)", () => {
    const draft = apply(
      twoOffers(),
      { type: "remove", offerId: 10 },
      { type: "remove", offerId: 11 },
    );
    expect(draftRows(draft)).toEqual([]);
    expect(draftIssues(draft)).toEqual([]);
  });

  it("forgets an offer that was added in the same draft", () => {
    const draft = apply(
      twoOffers(),
      { type: "add", offerId: 12 },
      { type: "remove", offerId: 12 },
    );
    expect(draft.removed).toEqual([]);
    expect(isDirty(draft)).toBe(false);
  });

  it("ignores an offer that is not in the stream", () => {
    const before = twoOffers();
    expect(apply(before, { type: "remove", offerId: 99 })).toBe(before);
  });
});

describe("pin, unpin and setPin", () => {
  it("pin freezes the current computed share", () => {
    const draft = apply(
      createDraft(stream([offer(10, 34), offer(11, 33), offer(12, 33)])),
      { type: "pin", offerId: 10 },
    );
    expect(draftRows(draft)[0]).toEqual({
      offerId: 10,
      share: 34,
      pinned: true,
    });
    expect(isDirty(draft)).toBe(true);
  });

  it("unpin returns the offer to the split", () => {
    const draft = apply(
      createDraft(stream([offer(10, 70, 70), offer(11, 30)])),
      { type: "unpin", offerId: 10 },
    );
    expect(shares(draft)).toEqual([50, 50]);
  });

  it("setPin changes a pinned share and re-splits the rest", () => {
    const draft = apply(
      createDraft(stream([offer(10, 70, 70), offer(11, 15), offer(12, 15)])),
      { type: "setPin", offerId: 10, share: 40 },
    );
    expect(shares(draft)).toEqual([40, 30, 30]);
  });

  it("setPin ignores an unpinned offer (D8)", () => {
    const before = twoOffers();
    expect(apply(before, { type: "setPin", offerId: 10, share: 20 })).toBe(
      before,
    );
  });

  it("rejects a pin that pushes the pinned total over 100 (D9)", () => {
    const before = createDraft(
      stream([offer(10, 60, 60), offer(11, 30, 30), offer(12, 10)]),
    );
    expect(apply(before, { type: "setPin", offerId: 11, share: 41 })).toBe(
      before,
    );
    expect(pinProblem(before, 11, 41)).toContain("101%");
    const allowed = apply(before, { type: "setPin", offerId: 11, share: 40 });
    expect(shares(allowed)).toEqual([60, 40, 0]);
  });

  it("rejects a value outside 0-100 or fractional", () => {
    const before = createDraft(stream([offer(10, 100, 100)]));
    for (const share of [-1, 101, 50.5, Number.NaN]) {
      expect(apply(before, { type: "setPin", offerId: 10, share })).toBe(
        before,
      );
    }
    expect(apply(before, { type: "setPin", offerId: 10, share: 0 })).not.toBe(
      before,
    );
  });

  it("pinned offers keep their value through adds and removes", () => {
    const draft = apply(
      createDraft(stream([offer(10, 50, 50), offer(11, 50)])),
      { type: "add", offerId: 12 },
    );
    expect(shares(draft)).toEqual([50, 25, 25]);
    expect(draftTotal(draftRows(draft))).toBe(100);
  });

  it("all offers pinned to a total other than 100 is reported", () => {
    const draft = createDraft(stream([offer(10, 60, 60), offer(11, 30, 30)]));
    expect(draftIssues(draft)).toMatchObject([{ kind: "total", total: 90 }]);
  });
});

describe("bringBack", () => {
  it("rejoins the stream unpinned and leaves the history", () => {
    const draft = apply(createDraft(stream([offer(10, 100)], HISTORY)), {
      type: "bringBack",
      offerId: 30,
    });
    expect(draftRows(draft)).toEqual([
      { offerId: 10, share: 50, pinned: false },
      { offerId: 30, share: 50, pinned: false },
    ]);
    expect(draft.removed.map((entry) => entry.offerId)).toEqual([31]);
    expect(toSaveRequest(draft)).toEqual({
      offers: [
        { offer_id: 10, share: 50, pinned: false },
        { offer_id: 30, share: 50, pinned: false },
      ],
      removed: [],
      removed_completely: [],
    });
  });

  it("brings back an offer removed in this draft", () => {
    const draft = apply(
      twoOffers(),
      { type: "remove", offerId: 10 },
      { type: "bringBack", offerId: 10 },
    );
    expect(shares(draft)).toEqual([50, 50]);
    expect(isDirty(draft)).toBe(false);
  });

  it("ignores an offer that is not in the history", () => {
    const before = twoOffers();
    expect(apply(before, { type: "bringBack", offerId: 99 })).toBe(before);
  });

  it("removing a brought-back saved offer again restores its saved timestamp", () => {
    const draft = apply(
      createDraft(stream([offer(10, 100)], HISTORY)),
      { type: "bringBack", offerId: 30 },
      { type: "remove", offerId: 30 },
    );
    expect(draft.removed).toContainEqual({
      offerId: 30,
      removedAt: "2026-11-02T10:00:00Z",
      origin: "editor",
      pinnedShare: null,
    });
    expect(isDirty(draft)).toBe(false);
    expect(toSaveRequest(draft).removed).toEqual([]);
  });

  it("a brought-back Keitaro removal keeps its origin when removed again", () => {
    const draft = apply(
      createDraft(stream([offer(10, 100)], HISTORY)),
      { type: "bringBack", offerId: 31 },
      { type: "remove", offerId: 31 },
    );
    expect(draft.removed).toContainEqual({
      offerId: 31,
      removedAt: "2026-11-01T10:00:00Z",
      origin: "keitaro",
      pinnedShare: null,
    });
  });
});

describe("bringBack and pins", () => {
  const pinnedTwo = () =>
    createDraft(stream([offer(10, 70, 70), offer(11, 30)]));

  it("removing a pinned offer records its pin and the rest re-split", () => {
    const draft = apply(pinnedTwo(), { type: "remove", offerId: 10 });
    expect(draft.removed).toEqual([
      { offerId: 10, removedAt: null, origin: "editor", pinnedShare: 70 },
    ]);
    expect(toSaveRequest(draft).removed).toEqual([
      { offer_id: 10, pinned_share: 70 },
    ]);
  });

  it("removing an unpinned offer records null", () => {
    const draft = apply(pinnedTwo(), { type: "remove", offerId: 11 });
    expect(toSaveRequest(draft).removed).toEqual([
      { offer_id: 11, pinned_share: null },
    ]);
  });

  it("a pin made in the same draft is recorded when the offer is removed", () => {
    const pinned = apply(
      twoOffers(),
      { type: "pin", offerId: 10 },
      { type: "setPin", offerId: 10, share: 20 },
      { type: "remove", offerId: 10 },
    );
    expect(toSaveRequest(pinned).removed).toEqual([
      { offer_id: 10, pinned_share: 20 },
    ]);
  });

  it("bringing it back in the same draft restores the pin and is clean", () => {
    const draft = apply(
      pinnedTwo(),
      { type: "remove", offerId: 10 },
      { type: "bringBack", offerId: 10 },
    );
    expect(draftRows(draft)).toContainEqual({
      offerId: 10,
      share: 70,
      pinned: true,
    });
    expect(shares(draft)).toEqual([30, 70]);
    expect(isDirty(draft)).toBe(false);
  });

  it("bringing back from history restores the pin", () => {
    const draft = apply(createDraft(stream([offer(10, 100)], PINNED_HISTORY)), {
      type: "bringBack",
      offerId: 40,
    });
    expect(draftRows(draft)).toEqual([
      { offerId: 10, share: 70, pinned: false },
      { offerId: 40, share: 30, pinned: true },
    ]);
    expect(draftIssues(draft)).toEqual([]);
  });

  it("bringing back an unpinned history entry joins the even split", () => {
    const draft = apply(createDraft(stream([offer(10, 100)], HISTORY)), {
      type: "bringBack",
      offerId: 30,
    });
    expect(draftRows(draft)[1]).toEqual({
      offerId: 30,
      share: 50,
      pinned: false,
    });
  });

  it("restores a pin even when the pinned total goes over 100, and Save is blocked", () => {
    const draft = apply(
      createDraft(stream([offer(10, 90, 90), offer(11, 10)], PINNED_HISTORY)),
      { type: "bringBack", offerId: 40 },
    );
    expect(draftRows(draft)).toContainEqual({
      offerId: 40,
      share: 30,
      pinned: true,
    });
    expect(draftIssues(draft)).toMatchObject([{ kind: "total", total: 120 }]);
  });

  it("a pin changed between bring back and remove is sent to be updated", () => {
    const draft = apply(
      createDraft(stream([offer(10, 70)], PINNED_HISTORY)),
      { type: "bringBack", offerId: 40 },
      { type: "setPin", offerId: 40, share: 10 },
      { type: "remove", offerId: 40 },
    );
    expect(isDirty(draft)).toBe(true);
    expect(toSaveRequest(draft).removed).toEqual([
      { offer_id: 40, pinned_share: 10 },
    ]);
  });
});

describe("bringBackProblem", () => {
  const listed = [{ id: 1, name: "A", state: "active", country: [] }];

  it("gives a reason for an offer missing from the loaded list", () => {
    expect(bringBackProblem(listed, 2)).toBe(
      "Offer no longer exists in Keitaro",
    );
  });

  it("allows a listed offer and any offer while the list is unavailable", () => {
    expect(bringBackProblem(listed, 1)).toBeNull();
    expect(bringBackProblem(undefined, 2)).toBeNull();
  });
});

describe("removeCompletely", () => {
  it("drops the history entry and reports it for the save", () => {
    const draft = apply(createDraft(stream([offer(10, 100)], HISTORY)), {
      type: "removeCompletely",
      offerId: 30,
    });
    expect(draft.removed.map((entry) => entry.offerId)).toEqual([31]);
    expect(removedCompletely(draft)).toEqual([30]);
    expect(isDirty(draft)).toBe(true);
    expect(toSaveRequest(draft).removed_completely).toEqual([30]);
  });

  it("an offer removed and then removed completely in one draft leaves the stream and the history", () => {
    const draft = apply(
      twoOffers(),
      { type: "remove", offerId: 10 },
      { type: "removeCompletely", offerId: 10 },
    );
    expect(toSaveRequest(draft)).toEqual({
      offers: [{ offer_id: 11, share: 100, pinned: false }],
      removed: [],
      removed_completely: [10],
    });
  });

  it("a new removal is sent as removed, not removed_completely", () => {
    const draft = apply(twoOffers(), { type: "remove", offerId: 10 });
    expect(toSaveRequest(draft)).toMatchObject({
      removed: [{ offer_id: 10, pinned_share: null }],
      removed_completely: [],
    });
  });

  it("ignores an offer still in the stream", () => {
    const before = twoOffers();
    expect(
      apply(before, { type: "removeCompletely", offerId: 10 }).offers,
    ).toEqual(before.offers);
  });
});

describe("discard and reset", () => {
  it("discard returns to the saved stream and clears dirty", () => {
    const draft = apply(
      createDraft(stream([offer(10, 100)], HISTORY)),
      { type: "add", offerId: 12 },
      { type: "bringBack", offerId: 30 },
      { type: "removeCompletely", offerId: 31 },
      { type: "pin", offerId: 10 },
      { type: "discard" },
    );
    expect(isDirty(draft)).toBe(false);
    expect(draft).toEqual(createDraft(stream([offer(10, 100)], HISTORY)));
  });

  it("reset re-seeds from a new saved stream", () => {
    const saved = stream([offer(10, 100)], HISTORY.slice(0, 1));
    const draft = apply(twoOffers(), { type: "reset", stream: saved });
    expect(draft.saved).toBe(saved);
    expect(isDirty(draft)).toBe(false);
    expect(draft.removed).toHaveLength(1);
  });
});

describe("isDirty", () => {
  it("is clean after removing the last offer and bringing it back", () => {
    const draft = apply(
      createDraft(stream([offer(10, 34), offer(11, 33), offer(12, 33)])),
      { type: "remove", offerId: 12 },
      { type: "bringBack", offerId: 12 },
    );
    expect(isDirty(draft)).toBe(false);
  });

  it("compares shares per offer, so a rejoin that moves the remainder is dirty", () => {
    const draft = apply(
      createDraft(stream([offer(10, 34), offer(11, 33), offer(12, 33)])),
      { type: "remove", offerId: 10 },
      { type: "bringBack", offerId: 10 },
    );
    expect(shares(draft)).toEqual([34, 33, 33]);
    expect(draftRows(draft).map((row) => row.offerId)).toEqual([11, 12, 10]);
    expect(isDirty(draft)).toBe(true);
  });

  it("is dirty after pinning and clean again after unpinning", () => {
    const draft = createDraft(stream([offer(10, 50), offer(11, 50)]));
    const pinned = apply(draft, { type: "pin", offerId: 10 });
    expect(isDirty(pinned)).toBe(true);
    expect(isDirty(apply(pinned, { type: "unpin", offerId: 10 }))).toBe(false);
  });
});
