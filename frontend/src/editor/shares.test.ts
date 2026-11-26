import { describe, expect, it } from "vitest";

import { splitShares, validateShares } from "./shares";

const N = null;

describe("splitShares reference cases (backend tests/services/test_shares.py)", () => {
  it.each<[(number | null)[], number[]]>([
    [[], []],
    [[N], [100]],
    [
      [N, N],
      [50, 50],
    ],
    [
      [N, N, N],
      [34, 33, 33],
    ],
    [
      [N, N, N, N],
      [25, 25, 25, 25],
    ],
    [
      [N, N, N, N, N],
      [20, 20, 20, 20, 20],
    ],
    [
      [N, N, N, N, N, N],
      [17, 17, 17, 17, 16, 16],
    ],
    [
      [N, N, N, N, N, N, N],
      [15, 15, 14, 14, 14, 14, 14],
    ],
    [
      [50, N, N, N],
      [50, 17, 17, 16],
    ],
    [
      [N, 30, N],
      [35, 30, 35],
    ],
    [
      [N, 33, N, N],
      [23, 33, 22, 22],
    ],
    [
      [60, 40],
      [60, 40],
    ],
    [
      [100, N],
      [100, 0],
    ],
    [
      [0, N, N],
      [0, 50, 50],
    ],
    [
      [70, N],
      [70, 30],
    ],
    [[50], [50]],
    [
      [60, 60],
      [60, 60],
    ],
    [
      [80, 50, N, N],
      [80, 50, 0, 0],
    ],
    [
      [N, 1, N, N],
      [33, 1, 33, 33],
    ],
    [
      [N, 2, N, N],
      [33, 2, 33, 32],
    ],
  ])("splits %j into %j", (pins, expected) => {
    expect(splitShares(pins)).toEqual(expected);
  });
});

function rows(...shares: number[]) {
  return shares.map((share, index) => ({ offerId: 100 + index, share }));
}

describe("validateShares", () => {
  it("accepts an empty draft and a total of 100", () => {
    expect(validateShares([])).toEqual([]);
    expect(validateShares(rows(60, 40))).toEqual([]);
  });

  it("names the total when it is not 100", () => {
    const [issue] = validateShares(rows(50, 40));
    expect(issue).toMatchObject({ kind: "total", total: 90 });
    expect(issue?.message).toBe("Total 90% — must be 100%");
    expect(validateShares(rows(60, 60))).toMatchObject([
      { kind: "total", total: 120 },
    ]);
  });

  it("rejects a duplicate offer", () => {
    const issues = validateShares([
      { offerId: 7, share: 50 },
      { offerId: 7, share: 50 },
    ]);
    expect(issues).toMatchObject([{ kind: "duplicate", offerIds: [7] }]);
  });

  it("rejects a share outside 0-100 or not a whole number", () => {
    expect(validateShares(rows(101, -1))).toMatchObject([
      { kind: "range", offerIds: [100, 101] },
    ]);
    expect(validateShares(rows(50.5, 49.5))).toMatchObject([
      { kind: "range", offerIds: [100, 101] },
    ]);
  });

  it("accepts the bounds 0 and 100", () => {
    expect(validateShares(rows(100, 0))).toEqual([]);
  });

  it("reports every broken rule at once", () => {
    const kinds = validateShares([
      { offerId: 1, share: 120 },
      { offerId: 1, share: 0 },
    ]).map((issue) => issue.kind);
    expect(kinds).toEqual(["range", "duplicate", "total"]);
  });
});
