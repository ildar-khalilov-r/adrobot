import { describe, expect, it } from "vitest";

import type { DraftRemoved } from "./draft";
import { removalNote } from "./RemovedSection";

const REMOVED_AT = "2026-11-20T10:00:00Z";
const WHEN = new Date(REMOVED_AT).toLocaleString("en");

function entry(overrides: Partial<DraftRemoved>): DraftRemoved {
  return {
    offerId: 7,
    removedAt: REMOVED_AT,
    origin: "editor",
    pinnedShare: null,
    ...overrides,
  };
}

describe("removalNote", () => {
  it("says an offer removed in this draft has no time yet", () => {
    expect(removalNote(entry({ removedAt: null }))).toBe(
      "Removed in this draft",
    );
    expect(removalNote(entry({ removedAt: null, pinnedShare: 40 }))).toBe(
      "Removed in this draft · was pinned at 40%",
    );
  });

  it("gives the time of an editor removal", () => {
    expect(removalNote(entry({}))).toBe(`Removed ${WHEN}`);
    expect(removalNote(entry({ pinnedShare: 0 }))).toBe(
      `Removed ${WHEN} · was pinned at 0%`,
    );
  });

  it("says when Adrobot noticed a Keitaro removal", () => {
    expect(removalNote(entry({ origin: "keitaro" }))).toBe(
      `Removed in Keitaro · noticed ${WHEN}`,
    );
    expect(removalNote(entry({ origin: "keitaro", pinnedShare: 25 }))).toBe(
      `Removed in Keitaro · noticed ${WHEN} · was pinned at 25%`,
    );
  });
});
