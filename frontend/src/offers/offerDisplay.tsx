import type { ReactNode } from "react";

import type { OfferOption } from "@/api/client";
import type { Translate } from "@/i18n/messages";

export type OfferDisplay = (offerId: number) => {
  name: string;
  label: ReactNode;
};

export function offerDisplay(
  offers: OfferOption[] | undefined,
  { showIds = false, t }: { showIds?: boolean; t: Translate },
): OfferDisplay {
  const names = new Map(offers?.map((offer) => [offer.id, offer.name]));
  return (offerId) => {
    const knownName = names.get(offerId);
    const name = knownName ?? t("Offer #{id}", { id: offerId });
    const label =
      showIds && knownName !== undefined ? (
        <>
          {name}{" "}
          <span className="text-xs text-muted-foreground">#{offerId}</span>
        </>
      ) : (
        name
      );
    return { name, label };
  };
}
