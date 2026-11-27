import type { OfferOption } from "@/api/client";

export function offerLabel(offer: OfferOption): string {
  const countries =
    offer.country.length > 0 ? ` (${offer.country.join(", ")})` : "";
  return `${offer.name}${countries} · ${offer.state}`;
}
