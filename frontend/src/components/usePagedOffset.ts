import { useState } from "react";

export const PAGE_SIZE = 20;

/** The offset of the page on screen, with handlers that step it by `PAGE_SIZE` and never below 0. */
export function usePagedOffset() {
  const [offset, setOffset] = useState(0);
  return {
    offset,
    onPrevious: () => setOffset(Math.max(0, offset - PAGE_SIZE)),
    onNext: () => setOffset(offset + PAGE_SIZE),
  };
}
