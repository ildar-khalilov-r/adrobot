import type {
  RemovedOfferView,
  SaveStreamRequest,
  StreamView,
} from "@/api/client";

import { TOTAL_SHARE, splitShares } from "./shares";

/** What the last save left behind: the stream the draft is compared with. */
export type SavedStream = Pick<StreamView, "offers" | "removed">;

/** An offer of the draft; `pin` is its pinned value, or null while it takes part in the even split. */
export interface DraftOffer {
  offerId: number;
  pin: number | null;
}

/** A removed offer; `removedAt` is null while the removal is only in this draft. */
export interface DraftRemoved {
  offerId: number;
  removedAt: string | null;
}

/**
 * The whole editable state of one stream: the draft is `offers` and `removed`, `saved` is what it
 * is compared with and what Discard returns to.
 *
 * IMPORTANT: everything else (shares, total, dirty, issues, the request body, what was removed
 * completely) is derived from these three fields by the functions below, never stored.
 */
export interface Draft {
  saved: SavedStream;
  offers: DraftOffer[];
  removed: DraftRemoved[];
}

export interface DraftRow {
  offerId: number;
  share: number;
  pinned: boolean;
}

export type DraftAction =
  | { type: "add"; offerId: number }
  | { type: "remove"; offerId: number }
  | { type: "pin"; offerId: number }
  | { type: "unpin"; offerId: number }
  | { type: "setPin"; offerId: number; share: number }
  | { type: "bringBack"; offerId: number }
  | { type: "removeCompletely"; offerId: number }
  | { type: "discard" }
  | { type: "reset"; stream: SavedStream }
  | { type: "rebase"; stream: SavedStream };

function sortRemoved(entries: DraftRemoved[]): DraftRemoved[] {
  return [...entries].sort((a, b) => {
    if (a.removedAt === null || b.removedAt === null) {
      return Number(b.removedAt === null) - Number(a.removedAt === null);
    }
    return Date.parse(b.removedAt) - Date.parse(a.removedAt);
  });
}

export function createDraft(saved: SavedStream): Draft {
  return {
    saved,
    offers: saved.offers.map((offer) => ({
      offerId: offer.offer_id,
      pin: offer.pinned ? offer.pinned_share : null,
    })),
    removed: sortRemoved(
      saved.removed.map((entry) => ({
        offerId: entry.offer_id,
        removedAt: entry.removed_at,
      })),
    ),
  };
}

/** Each offer with the share the D3 rule gives it, in draft order. */
export function draftRows(draft: Draft): DraftRow[] {
  const shares = splitShares(draft.offers.map((offer) => offer.pin));
  return draft.offers.map((offer, index) => ({
    offerId: offer.offerId,
    share: shares[index] ?? 0,
    pinned: offer.pin !== null,
  }));
}

export function draftTotal(rows: DraftRow[]): number {
  return rows.reduce((sum, row) => sum + row.share, 0);
}

/**
 * Whether Save has anything to send: the draft differs from the saved stream in offers, pins,
 * computed shares or removed offers, compared per offer id.
 *
 * NOTE: a stream whose Keitaro shares break the rule (changed directly in Keitaro) is dirty from the
 * start, because saving would rewrite it.
 */
export function isDirty(draft: Draft, rows = draftRows(draft)): boolean {
  const saved = new Map(draft.saved.offers.map((o) => [o.offer_id, o]));
  if (rows.length !== saved.size) {
    return true;
  }
  const changedOffer = draft.offers.some((offer, index) => {
    const was = saved.get(offer.offerId);
    return (
      was === undefined ||
      was.share !== rows[index]?.share ||
      (was.pinned ? was.pinned_share : null) !== offer.pin
    );
  });
  const savedRemoved = new Set(draft.saved.removed.map((e) => e.offer_id));
  const sameRemoved =
    draft.removed.length === savedRemoved.size &&
    draft.removed.every((entry) => savedRemoved.has(entry.offerId));
  return changedOffer || !sameRemoved;
}

/** Offers that were in the stream or its history and are now gone from both; their history is cleared. */
export function removedCompletely(draft: Draft): number[] {
  const kept = new Set([
    ...draft.offers.map((offer) => offer.offerId),
    ...draft.removed.map((entry) => entry.offerId),
  ]);
  return [
    ...draft.saved.offers.map((offer) => offer.offer_id),
    ...draft.saved.removed.map((entry) => entry.offer_id),
  ].filter((id) => !kept.has(id));
}

/** The `PUT /api/streams/{id}/offers` body for this draft. */
export function toSaveRequest(draft: Draft): SaveStreamRequest {
  return {
    offers: draftRows(draft).map((row) => ({
      offer_id: row.offerId,
      share: row.share,
      pinned: row.pinned,
    })),
    removed: draft.removed
      .filter((entry) => entry.removedAt === null)
      .map((entry) => entry.offerId),
    removed_completely: removedCompletely(draft),
  };
}

/**
 * Why a pin of `share` on `offerId` is refused, or null when it is allowed (D9).
 *
 * NOTE: the pinned shares may not total more than 100, so a typed value that would push them over
 * is rejected at input instead of leaving the draft invalid.
 */
export function pinProblem(
  draft: Draft,
  offerId: number,
  share: number,
): string | null {
  if (!Number.isInteger(share) || share < 0 || share > TOTAL_SHARE) {
    return `A pinned share must be a whole number from 0 to ${TOTAL_SHARE}`;
  }
  const others = draft.offers
    .filter((offer) => offer.offerId !== offerId)
    .reduce((sum, offer) => sum + (offer.pin ?? 0), 0);
  if (others + share > TOTAL_SHARE) {
    return `Pinned shares would total ${others + share}% — at most ${TOTAL_SHARE}% (${TOTAL_SHARE - others}% left)`;
  }
  return null;
}

function mapOffer(
  draft: Draft,
  offerId: number,
  change: (offer: DraftOffer) => DraftOffer,
): Draft {
  return {
    ...draft,
    offers: draft.offers.map((offer) =>
      offer.offerId === offerId ? change(offer) : offer,
    ),
  };
}

/** Rejoins the stream unpinned (D10); an offer already in the stream is left alone (A2). */
function join(draft: Draft, offerId: number): Draft {
  if (draft.offers.some((offer) => offer.offerId === offerId)) {
    return draft;
  }
  return {
    ...draft,
    offers: [...draft.offers, { offerId, pin: null }],
    removed: draft.removed.filter((entry) => entry.offerId !== offerId),
  };
}

function leave(draft: Draft, offerId: number): Draft {
  if (!draft.offers.some((offer) => offer.offerId === offerId)) {
    return draft;
  }
  const original: RemovedOfferView | undefined = draft.saved.removed.find(
    (entry) => entry.offer_id === offerId,
  );
  const wasSaved = draft.saved.offers.some(
    (offer) => offer.offer_id === offerId,
  );
  // NOTE: an offer brought back from the saved history and removed again keeps its saved timestamp,
  // so the round trip leaves the draft clean; an offer added in this draft and removed again leaves no history.
  const entries: DraftRemoved[] =
    original !== undefined
      ? [{ offerId, removedAt: original.removed_at }]
      : wasSaved
        ? [{ offerId, removedAt: null }]
        : [];
  return {
    ...draft,
    offers: draft.offers.filter((offer) => offer.offerId !== offerId),
    removed: sortRemoved([...draft.removed, ...entries]),
  };
}

export function draftReducer(draft: Draft, action: DraftAction): Draft {
  switch (action.type) {
    case "add":
      return join(draft, action.offerId);
    case "bringBack":
      return draft.removed.some((entry) => entry.offerId === action.offerId)
        ? join(draft, action.offerId)
        : draft;
    case "remove":
      return leave(draft, action.offerId);
    case "pin": {
      const row = draftRows(draft).find((r) => r.offerId === action.offerId);
      if (row === undefined || row.pinned) {
        return draft;
      }
      return pinProblem(draft, row.offerId, row.share) === null
        ? mapOffer(draft, row.offerId, (offer) => ({
            ...offer,
            pin: row.share,
          }))
        : draft;
    }
    case "unpin":
      return mapOffer(draft, action.offerId, (offer) => ({
        ...offer,
        pin: null,
      }));
    case "setPin": {
      // IMPORTANT: a share is editable only while pinned (D8); an invalid value leaves the draft as it was.
      const target = draft.offers.find((o) => o.offerId === action.offerId);
      if (
        target === undefined ||
        target.pin === null ||
        pinProblem(draft, action.offerId, action.share) !== null
      ) {
        return draft;
      }
      return mapOffer(draft, action.offerId, (offer) => ({
        ...offer,
        pin: action.share,
      }));
    }
    case "removeCompletely":
      return {
        ...draft,
        removed: draft.removed.filter(
          (entry) => entry.offerId !== action.offerId,
        ),
      };
    case "discard":
      return createDraft(draft.saved);
    case "reset":
      return createDraft(action.stream);
    case "rebase":
      return { ...draft, saved: action.stream };
  }
}
