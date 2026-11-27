import type { UseQueryResult } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "./client";
import { combineLookups, type LookupQueries } from "./lookups";

interface Fake {
  data?: unknown[];
  error?: Error;
  refetch?: () => void;
}

function query({ data, error, refetch = vi.fn() }: Fake = {}) {
  return {
    data,
    error: error ?? null,
    isError: error !== undefined,
    refetch,
  } as unknown as UseQueryResult<never[], Error>;
}

function queries(overrides: Partial<Record<keyof LookupQueries, Fake>> = {}) {
  const ok: Fake = { data: [] };
  return {
    offers: query(overrides.offers ?? ok),
    domains: query(overrides.domains ?? ok),
    groups: query(overrides.groups ?? ok),
    trafficSources: query(overrides.trafficSources ?? ok),
  } as LookupQueries;
}

describe("combineLookups", () => {
  it("is ready when all four have data", () => {
    expect(combineLookups(queries()).status).toBe("ready");
  });

  it("is pending while any has no data and none failed", () => {
    expect(combineLookups(queries({ groups: {} })).status).toBe("pending");
  });

  it("is failed as soon as one fails, even while others are pending", () => {
    const result = combineLookups(
      queries({
        domains: { error: new ApiError(502, "down", { hasBody: true }) },
        groups: {},
      }),
    );
    expect(result.status).toBe("failed");
  });

  it("ignores a failed refetch that kept its data", () => {
    const result = combineLookups(
      queries({ offers: { data: [], error: new Error("late") } }),
    );
    expect(result.status).toBe("ready");
  });

  it("retries only the queries in error", () => {
    const failedRefetch = vi.fn();
    const okRefetch = vi.fn();
    const result = combineLookups(
      queries({
        offers: { data: [], refetch: okRefetch },
        domains: { error: new Error("x"), refetch: failedRefetch },
      }),
    );
    if (result.status !== "failed") {
      throw new Error("expected failed");
    }
    result.retry();
    expect(failedRefetch).toHaveBeenCalledTimes(1);
    expect(okRefetch).not.toHaveBeenCalled();
  });
});
