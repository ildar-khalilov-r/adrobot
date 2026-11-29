import type { OfferOption } from "@/api/client";
import { stateLabel, type Translate } from "@/i18n/messages";

export function offerLabel(offer: OfferOption, t: Translate): string {
  const countries =
    offer.country.length > 0 ? ` (${offer.country.join(", ")})` : "";
  return `${offer.name}${countries} · ${stateLabel(offer.state, t)}`;
}
