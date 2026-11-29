import type { OfferOption } from "@/api/client";
import { LookupCombobox } from "@/components/LookupCombobox";
import { offerLabel } from "@/components/offerLabel";

import { useLanguage } from "@/i18n/language";

interface OfferPickerProps {
  offers: OfferOption[] | undefined;
  selectedIds: readonly number[];
  onSelect: (offerId: number) => void;
  label?: string;
  describedBy?: string;
  activeOnly?: boolean;
  emptyMessage?: string;
}

export function OfferPicker({
  offers,
  selectedIds,
  onSelect,
  label,
  describedBy,
  activeOnly = false,
  emptyMessage,
}: OfferPickerProps) {
  const { t } = useLanguage();
  const selected = new Set(selectedIds);
  const available = offers?.filter((offer) => !selected.has(offer.id));

  return (
    <LookupCombobox
      aria-label={label ?? t("Add an offer")}
      aria-describedby={describedBy}
      options={available}
      value={null}
      onSelect={onSelect}
      optionLabel={(offer) => offerLabel(offer, t)}
      optionDisabled={(offer) => activeOnly && offer.state !== "active"}
      placeholder={t("Add an offer…")}
      emptyMessage={emptyMessage ?? t("No offers left to add")}
    />
  );
}
