import type { ReactNode } from "react";

import { useLanguage } from "@/i18n/language";

import { Button } from "@/components/ui/button";
import { english, type Translate } from "@/i18n/messages";

/** The rows a page shows: where it starts, how many it holds, and the grand total when the API reports one. */
export interface PageShown {
  offset: number;
  count: number;
  total?: number;
}

const EMPTY_PAGE_MESSAGES = {
  campaigns: "No campaigns at offset {offset}{suffix}",
  rows: "No rows at offset {offset}{suffix}",
} as const;

type PageNoun = keyof typeof EMPTY_PAGE_MESSAGES;

interface PagerProps {
  shown: PageShown | undefined;
  noun: PageNoun;
  offset: number;
  isFetching: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

export function pagerSummary(
  shown: PageShown,
  noun: PageNoun,
  t: Translate = english,
): string {
  const suffix =
    shown.total === undefined ? "" : t(" of {total}", { total: shown.total });
  if (shown.count === 0) {
    const { offset } = shown;
    return t(EMPTY_PAGE_MESSAGES[noun], { offset, suffix });
  }
  return `${shown.offset + 1}–${shown.offset + shown.count}${suffix}`;
}

/** Previous/Next with a summary of the rows shown; both buttons are disabled while a page loads. */
export function Pager({
  shown,
  noun,
  offset,
  isFetching,
  canNext,
  onPrevious,
  onNext,
}: PagerProps) {
  const { t } = useLanguage();
  return (
    <nav
      aria-label={t("Pagination")}
      className="flex items-center justify-between"
    >
      <p className="text-sm text-muted-foreground">
        {shown ? pagerSummary(shown, noun, t) : null}
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={offset === 0 || isFetching}
          onClick={onPrevious}
        >
          {t("Previous")}
        </Button>
        <Button
          variant="outline"
          disabled={!canNext || isFetching}
          onClick={onNext}
        >
          {t("Next")}
        </Button>
      </div>
    </nav>
  );
}

/** Dims the page and marks it busy while the previous page is shown as a placeholder. */
export function StalePage({
  stale,
  children,
}: {
  stale: boolean;
  children: ReactNode;
}) {
  return (
    <div aria-busy={stale} className={stale ? "opacity-60" : undefined}>
      {children}
    </div>
  );
}
