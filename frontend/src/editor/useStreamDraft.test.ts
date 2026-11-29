import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { StreamView } from "@/api/client";
import { draftRows } from "@/offers/draftOffers";

import { isDirty } from "./draft";
import { useStreamDraft } from "./useStreamDraft";

function stream(shares: number[]): StreamView {
  return {
    id: 1,
    name: "s",
    position: 1,
    state: "active",
    type: "default",
    schema: "landings",
    action_type: null,
    action_payload: null,
    filters: [],
    offers: shares.map((share, index) => ({
      offer_id: 10 + index,
      share,
      state: "active",
      pinned: false,
      pinned_share: null,
    })),
    removed: [],
  };
}

describe("useStreamDraft", () => {
  it("re-seeds a clean draft when the stream is replaced", () => {
    const { result, rerender } = renderHook(
      ({ source }) => useStreamDraft(source),
      { initialProps: { source: stream([100]) } },
    );
    rerender({ source: stream([50, 50]) });
    expect(draftRows(result.current.draft)).toHaveLength(2);
  });

  it("keeps a dirty draft when the stream is replaced", () => {
    const { result, rerender } = renderHook(
      ({ source }) => useStreamDraft(source),
      { initialProps: { source: stream([100]) } },
    );
    act(() => {
      result.current.dispatch({ type: "add", offerId: 20 });
    });
    const next = stream([50, 50]);
    rerender({ source: next });
    expect(result.current.draft.saved).toBe(next);
    expect(isDirty(result.current.draft)).toBe(true);
    expect(draftRows(result.current.draft).map((r) => r.offerId)).toEqual([
      10, 20,
    ]);
  });

  it("re-seeds from the saved response on reset", () => {
    const source = stream([100]);
    const { result } = renderHook(() => useStreamDraft(source));
    act(() => {
      result.current.dispatch({ type: "add", offerId: 20 });
      result.current.dispatch({ type: "reset", stream: stream([50, 50]) });
    });
    expect(isDirty(result.current.draft)).toBe(false);
    expect(draftRows(result.current.draft)).toHaveLength(2);
  });
});
