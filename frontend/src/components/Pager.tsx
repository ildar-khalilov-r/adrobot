import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

/** The rows a page shows: where it starts, how many it holds, and the grand total when the API reports one. */
export interface PageShown {
  offset: number;
  count: number;
  total?: number;
}

interface PagerProps {
  shown: PageShown | undefined;
  noun: string;
  offset: number;
  isFetching: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

export function pagerSummary(shown: PageShown, noun: string): string {
  const of = shown.total === undefined ? "" : ` of ${shown.total}`;
  if (shown.count === 0) {
    return `No ${noun} at offset ${shown.offset}${of}`;
  }
  return `${shown.offset + 1}–${shown.offset + shown.count}${of}`;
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
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between">
      <p className="text-sm text-muted-foreground">
        {shown ? pagerSummary(shown, noun) : null}
      </p>
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={offset === 0 || isFetching}
          onClick={onPrevious}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          disabled={!canNext || isFetching}
          onClick={onNext}
        >
          Next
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
