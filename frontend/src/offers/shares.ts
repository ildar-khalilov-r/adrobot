/** The share rule (`plans/plan.md` D3) and the draft check (D4, D9); the twin of `backend/src/adrobot/services/shares.py`. */

import { english, type Translate } from "@/i18n/messages";

export const TOTAL_SHARE = 100;

/** Why a typed pinned share is refused when it is not a whole number in range. */
export function pinRangeMessage(t: Translate): string {
  return t("A pinned share must be a whole number from 0 to {max}", {
    max: TOTAL_SHARE,
  });
}

export interface ShareRow {
  offerId: number;
  share: number;
}

export type ShareIssue =
  | { kind: "range"; offerIds: number[]; message: string }
  | { kind: "duplicate"; offerIds: number[]; message: string }
  | { kind: "total"; total: number; message: string };

/**
 * Gives every offer its share: a pin keeps its value, the rest split evenly (D3).
 *
 * NOTE: `pins[i]` is offer i's pinned value, or null when it is unpinned. Unpinned offers divide
 * `100 - pinned total` evenly and the first `remainder` of them get one extra.
 *
 * IMPORTANT: pins totalling more than 100 leave nothing to split, so unpinned offers get 0;
 * `validateShares` is what rejects such a draft.
 */
export function splitShares(pins: readonly (number | null)[]): number[] {
  const pinnedTotal = pins.reduce<number>((sum, pin) => sum + (pin ?? 0), 0);
  const unpinnedCount = pins.filter((pin) => pin === null).length;
  if (unpinnedCount === 0) {
    return pins.map((pin) => pin ?? 0);
  }
  const free = Math.max(TOTAL_SHARE - pinnedTotal, 0);
  const base = Math.floor(free / unpinnedCount);
  const remainder = free % unpinnedCount;
  let unpinnedSeen = 0;
  return pins.map((pin) => {
    if (pin !== null) {
      return pin;
    }
    const share = base + (unpinnedSeen < remainder ? 1 : 0);
    unpinnedSeen += 1;
    return share;
  });
}

/**
 * Lists every rule a draft breaks; an empty list means it can be saved, an empty draft included (A3).
 *
 * NOTE: the backend checks the sum and duplicates (`validate_draft`) and its request schema checks
 * the 0-100 integer range; this twin checks all three so Save is blocked before a round trip.
 */
export function validateShares(
  rows: readonly ShareRow[],
  t: Translate = english,
): ShareIssue[] {
  const issues: ShareIssue[] = [];
  const outOfRange = rows
    .filter(
      ({ share }) =>
        !Number.isInteger(share) || share < 0 || share > TOTAL_SHARE,
    )
    .map(({ offerId }) => offerId);
  if (outOfRange.length > 0) {
    issues.push({
      kind: "range",
      offerIds: outOfRange,
      message: t("Each share must be a whole number from 0 to {max}", {
        max: TOTAL_SHARE,
      }),
    });
  }
  const seen = new Set<number>();
  const duplicates = new Set<number>();
  for (const { offerId } of rows) {
    (seen.has(offerId) ? duplicates : seen).add(offerId);
  }
  if (duplicates.size > 0) {
    issues.push({
      kind: "duplicate",
      offerIds: [...duplicates],
      message: t("An offer can appear only once in a stream"),
    });
  }
  if (rows.length > 0) {
    const total = rows.reduce((sum, { share }) => sum + share, 0);
    if (total !== TOTAL_SHARE) {
      issues.push({
        kind: "total",
        total,
        message: t("Total {total}% — must be {max}%", {
          total,
          max: TOTAL_SHARE,
        }),
      });
    }
  }
  return issues;
}
