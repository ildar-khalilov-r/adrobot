import type { DraftOfferIn } from "@/api/client";

import { splitShares } from "./shares";

/** An offer of the draft with `pin` set to null when it takes part in the even split. */
export interface DraftOffer {
  offerId: number;
  pin: number | null;
}

export interface DraftRow {
  offerId: number;
  share: number;
  pinned: boolean;
}

export function draftRows({ offers }: { offers: DraftOffer[] }): DraftRow[] {
  const shares = splitShares(offers.map((offer) => offer.pin));
  return offers.map((offer, index) => ({
    offerId: offer.offerId,
    share: shares[index] ?? 0,
    pinned: offer.pin !== null,
  }));
}

export function draftTotal(rows: DraftRow[]): number {
  return rows.reduce((sum, row) => sum + row.share, 0);
}

export function toDraftOffers(rows: DraftRow[]): DraftOfferIn[] {
  return rows.map(({ offerId, share, pinned }) => ({
    offer_id: offerId,
    share,
    pinned,
  }));
}
