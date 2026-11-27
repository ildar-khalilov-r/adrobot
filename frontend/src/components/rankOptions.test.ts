import { describe, expect, it } from "vitest";

import { rankOptions } from "@/components/rankOptions";

const OPTIONS = [
  { id: 12, name: "12 Casino" },
  { id: 1, name: "1 Slots" },
  { id: 120, name: "120 Poker" },
  { id: 7, name: "Bonus 1" },
];
const label = (option: { name: string }) => option.name;

describe("rankOptions", () => {
  it("returns everything for a blank query", () => {
    expect(rankOptions(OPTIONS, "  ", label)).toEqual(OPTIONS);
  });

  it("puts the exact id first, then id prefixes and name matches in order", () => {
    const ids = rankOptions(OPTIONS, "1", label).map((option) => option.id);
    expect(ids).toEqual([1, 12, 120, 7]);
  });

  it("matches names case-insensitively", () => {
    expect(rankOptions(OPTIONS, "poker", label)).toEqual([OPTIONS[2]]);
  });

  it("returns nothing when nothing matches", () => {
    expect(rankOptions(OPTIONS, "zzz", label)).toEqual([]);
  });
});
