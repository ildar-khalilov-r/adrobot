import { useId } from "react";

import { type OfferOption } from "@/api/client";
import { EmptyState } from "@/components/StateViews";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import {
  bringBackProblem,
  type Draft,
  type DraftAction,
  type DraftRemoved,
} from "./draft";

type Dispatch = (action: DraftAction) => void;
type NameOf = (offerId: number) => string;

const KEITARO_REMOVAL_HELP =
  "Removed directly in Keitaro. Keitaro keeps no history, so this is when Adrobot first noticed it missing, not when it was removed.";

/**
 * An "i" icon showing KEITARO_REMOVAL_HELP on hover or focus.
 *
 * IMPORTANT: the tooltip exists only while open, so the same text is also rendered screen-reader-only
 * under `helpId`, which Bring back references through `aria-describedby`.
 */
function KeitaroRemovalInfo({ helpId }: { helpId: string }) {
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          type="button"
          aria-label="About this time"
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
        <TooltipContent>{KEITARO_REMOVAL_HELP}</TooltipContent>
      </Tooltip>
      <span id={helpId} className="sr-only">
        {KEITARO_REMOVAL_HELP}
      </span>
    </>
  );
}

export function removalNote(entry: DraftRemoved): string {
  const pinned =
    entry.pinnedShare === null ? "" : ` · was pinned at ${entry.pinnedShare}%`;
  if (entry.removedAt === null) {
    return `Removed in this draft${pinned}`;
  }
  const when = new Date(entry.removedAt).toLocaleString();
  return entry.origin === "keitaro"
    ? `Removed in Keitaro · noticed ${when}${pinned}`
    : `Removed ${when}${pinned}`;
}

function RemovedItem({
  entry,
  offers,
  nameOf,
  dispatch,
}: {
  entry: DraftRemoved;
  offers: OfferOption[] | undefined;
  nameOf: NameOf;
  dispatch: Dispatch;
}) {
  const name = nameOf(entry.offerId);
  const helpId = useId();
  const problemId = useId();
  const problem = bringBackProblem(offers, entry.offerId);
  const fromKeitaro = entry.origin === "keitaro";
  const describedBy =
    [fromKeitaro ? helpId : null, problem === null ? null : problemId]
      .filter((id) => id !== null)
      .join(" ") || undefined;
  return (
    <li className="flex items-start justify-between gap-2 text-sm">
      <span className="grid gap-0.5">
        <span>{name}</span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          {removalNote(entry)}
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
          aria-label={`Bring back ${name}`}
          aria-describedby={describedBy}
          disabled={problem !== null}
          onClick={() =>
            dispatch({ type: "bringBack", offerId: entry.offerId })
          }
        >
          Bring back
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Remove ${name} completely`}
          onClick={() =>
            dispatch({ type: "removeCompletely", offerId: entry.offerId })
          }
        >
          Remove completely
        </Button>
      </span>
    </li>
  );
}

export function RemovedSection({
  draft,
  offers,
  nameOf,
  dispatch,
}: {
  draft: Draft;
  offers: OfferOption[] | undefined;
  nameOf: NameOf;
  dispatch: Dispatch;
}) {
  return (
    <section className="space-y-2" aria-label="Removed offers">
      <h3 className="text-sm font-medium">Removed</h3>
      {draft.removed.length === 0 ? (
        <EmptyState message="No removed offers." />
      ) : (
        <ul className="space-y-2">
          {draft.removed.map((entry) => (
            <RemovedItem
              key={entry.offerId}
              entry={entry}
              offers={offers}
              nameOf={nameOf}
              dispatch={dispatch}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
