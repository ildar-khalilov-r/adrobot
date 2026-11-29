import { useId } from "react";

import { useLanguage } from "@/i18n/language";

import { type OfferOption } from "@/api/client";
import { EmptyState } from "@/components/StateViews";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { translator, type Language } from "@/i18n/messages";
import type { OfferDisplay } from "@/offers/offerDisplay";

import {
  bringBackProblem,
  type Draft,
  type DraftAction,
  type DraftRemoved,
} from "./draft";

type Dispatch = (action: DraftAction) => void;

const KEITARO_REMOVAL_HELP =
  "Removed directly in Keitaro. Keitaro keeps no history, so this is when Adrobot first noticed it missing, not when it was removed.";

/**
 * An "i" icon explaining the time shown for a Keitaro removal.
 *
 * IMPORTANT: the tooltip exists only while open, so the same text is also rendered screen-reader-only
 * under `helpId`, which Bring back references through `aria-describedby`.
 */
function KeitaroRemovalInfo({ helpId }: { helpId: string }) {
  const { t } = useLanguage();
  const help = t(KEITARO_REMOVAL_HELP);
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          type="button"
          aria-label={t("About this time")}
          className="inline-flex rounded-full outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
        </TooltipTrigger>
        <TooltipContent>{help}</TooltipContent>
      </Tooltip>
      <span id={helpId} className="sr-only">
        {help}
      </span>
    </>
  );
}

export function removalNote(
  entry: DraftRemoved,
  language: Language = "en",
): string {
  const t = translator(language);
  const pinned =
    entry.pinnedShare === null
      ? ""
      : t(" · was pinned at {share}%", { share: entry.pinnedShare });
  if (entry.removedAt === null) {
    return t("Removed in this draft") + pinned;
  }
  const when = new Date(entry.removedAt).toLocaleString(language);
  const note =
    entry.origin === "keitaro"
      ? t("Removed in Keitaro · noticed {when}", { when })
      : t("Removed {when}", { when });
  return note + pinned;
}

function RemovedItem({
  entry,
  offers,
  displayOffer,
  dispatch,
}: {
  entry: DraftRemoved;
  offers: OfferOption[] | undefined;
  displayOffer: OfferDisplay;
  dispatch: Dispatch;
}) {
  const { language, t } = useLanguage();
  const { name, label } = displayOffer(entry.offerId);
  const helpId = useId();
  const problemId = useId();
  const problem = bringBackProblem(offers, entry.offerId, t);
  const fromKeitaro = entry.origin === "keitaro";
  const describedBy =
    [fromKeitaro ? helpId : null, problem === null ? null : problemId]
      .filter((id) => id !== null)
      .join(" ") || undefined;
  return (
    <li className="flex items-start justify-between gap-2 text-sm">
      <span className="grid gap-0.5">
        <span>{label}</span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {removalNote(entry, language)}
          {fromKeitaro && <KeitaroRemovalInfo helpId={helpId} />}
        </span>
        {problem !== null && (
          <span id={problemId} className="text-xs text-destructive">
            {problem}
          </span>
        )}
      </span>
      <span className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-label={t("Bring back {name}", { name })}
          aria-describedby={describedBy}
          disabled={problem !== null}
          onClick={() =>
            dispatch({ type: "bringBack", offerId: entry.offerId })
          }
        >
          {t("Bring back")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label={t("Remove {name} completely", { name })}
          onClick={() =>
            dispatch({ type: "removeCompletely", offerId: entry.offerId })
          }
        >
          {t("Remove completely")}
        </Button>
      </span>
    </li>
  );
}

export function RemovedSection({
  draft,
  offers,
  displayOffer,
  dispatch,
}: {
  draft: Draft;
  offers: OfferOption[] | undefined;
  displayOffer: OfferDisplay;
  dispatch: Dispatch;
}) {
  const { t } = useLanguage();
  return (
    <section className="space-y-2" aria-label={t("Removed offers")}>
      <h3 className="text-sm font-medium">{t("Removed")}</h3>
      {draft.removed.length === 0 ? (
        <EmptyState message={t("No removed offers.")} />
      ) : (
        <ul className="space-y-2">
          {draft.removed.map((entry) => (
            <RemovedItem
              key={entry.offerId}
              entry={entry}
              offers={offers}
              displayOffer={displayOffer}
              dispatch={dispatch}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
