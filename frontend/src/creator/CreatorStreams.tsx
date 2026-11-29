import type { KeitaroStep, OfferOption } from "@/api/client";
import { OfferPicker } from "@/components/OfferPicker";
import type { FlagChange } from "@/components/useFlaggedIds";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { draftRows, draftTotal, type DraftOffer } from "@/offers/draftOffers";
import { offerDisplay, type OfferDisplay } from "@/offers/offerDisplay";
import { OffersTable } from "@/offers/OffersTable";

import { useLanguage } from "@/i18n/language";

import type { CreatorDraft, StreamErrors } from "./createDraft";

export function FieldError({
  id,
  message,
}: {
  id: string;
  message: string | undefined;
}) {
  return message ? (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

function GeoFields({
  geo,
  url,
  errors,
  failedAlertId,
  onChange,
}: {
  geo: string;
  url: string;
  errors: Pick<StreamErrors, "geo" | "url">;
  failedAlertId: string | undefined;
  onChange: (next: Pick<CreatorDraft, "geo" | "url">) => void;
}) {
  const { t } = useLanguage();
  return (
    <fieldset
      aria-describedby={failedAlertId}
      className="min-w-0 space-y-3 rounded-lg border p-4"
    >
      <legend className="px-1 text-sm font-medium">{t("Geo stream")}</legend>
      <div className="grid gap-2">
        <Label htmlFor="geo-stream-geo">{t("Geo code")}</Label>
        <Input
          id="geo-stream-geo"
          value={geo}
          maxLength={2}
          aria-invalid={Boolean(errors.geo)}
          aria-describedby={errors.geo ? "geo-stream-geo-error" : undefined}
          onChange={(event) =>
            onChange({ geo: event.target.value.toUpperCase(), url })
          }
        />
        <FieldError id="geo-stream-geo-error" message={errors.geo} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="geo-stream-url">{t("Redirect URL")}</Label>
        <Input
          id="geo-stream-url"
          type="url"
          value={url}
          aria-invalid={Boolean(errors.url)}
          aria-describedby={errors.url ? "geo-stream-url-error" : undefined}
          onChange={(event) => onChange({ geo, url: event.target.value })}
        />
        <FieldError id="geo-stream-url-error" message={errors.url} />
      </div>
    </fieldset>
  );
}

function OfferFields({
  selected,
  errors,
  offers,
  displayOffer,
  failedAlertId,
  onChange,
  onRejectedChange,
}: {
  selected: DraftOffer[];
  errors: Pick<StreamErrors, "offers">;
  offers: OfferOption[] | undefined;
  displayOffer: OfferDisplay;
  failedAlertId: string | undefined;
  onChange: (next: DraftOffer[]) => void;
  onRejectedChange: FlagChange;
}) {
  const { t } = useLanguage();
  const rows = draftRows({ offers: selected });
  const errorId = "offer-stream-offers-error";

  function setPin(offerId: number, pin: number | null) {
    onChange(
      selected.map((offer) =>
        offer.offerId === offerId ? { ...offer, pin } : offer,
      ),
    );
  }

  return (
    <fieldset
      aria-describedby={failedAlertId}
      className="min-w-0 space-y-3 rounded-lg border p-4"
    >
      <legend className="px-1 text-sm font-medium">{t("Offer stream")}</legend>
      {rows.length > 0 && (
        <>
          <OffersTable
            rows={rows}
            label={t("Offers of offer stream")}
            displayOffer={displayOffer}
            onPin={({ offerId, share }, pinned) =>
              setPin(offerId, pinned ? share : null)
            }
            onShareChange={setPin}
            onRejectedChange={onRejectedChange}
            onRemove={(offerId) =>
              onChange(selected.filter((offer) => offer.offerId !== offerId))
            }
          />
          <p className="text-sm font-medium">
            {t("Total: {total}%", { total: draftTotal(rows) })}
          </p>
        </>
      )}
      <OfferPicker
        offers={offers}
        selectedIds={rows.map((row) => row.offerId)}
        onSelect={(offerId) => onChange([...selected, { offerId, pin: null }])}
        label={t("Offer")}
        describedBy={errors.offers ? errorId : undefined}
        activeOnly
        emptyMessage={
          rows.length === 0 ? t("No offer options in Keitaro") : undefined
        }
      />
      <FieldError id={errorId} message={errors.offers} />
    </fieldset>
  );
}

export function CreatorStreams({
  draft,
  errors,
  offers,
  failedStep,
  failureId,
  onChange,
  onRejectedChange,
}: {
  draft: CreatorDraft;
  errors: StreamErrors;
  offers: OfferOption[] | undefined;
  failedStep: KeitaroStep | undefined;
  failureId: string;
  onChange: (draft: CreatorDraft) => void;
  onRejectedChange: FlagChange;
}) {
  const { t } = useLanguage();
  const displayOffer = offerDisplay(offers, { t });
  const alertFor = (step: KeitaroStep) =>
    failedStep === step ? failureId : undefined;

  return (
    <section aria-labelledby="creator-streams" className="space-y-3">
      <h2 id="creator-streams" className="text-base font-medium">
        {t("Streams")}
      </h2>
      <GeoFields
        geo={draft.geo}
        url={draft.url}
        errors={errors}
        failedAlertId={alertFor("geo_stream")}
        onChange={(next) => onChange({ ...draft, ...next })}
      />
      <OfferFields
        selected={draft.offers}
        errors={errors}
        offers={offers}
        displayOffer={displayOffer}
        failedAlertId={alertFor("offer_stream")}
        onChange={(next) => onChange({ ...draft, offers: next })}
        onRejectedChange={onRejectedChange}
      />
    </section>
  );
}
