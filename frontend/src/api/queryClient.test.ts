import { describe, expect, it } from "vitest";

import { ApiError } from "./client";
import { createQueryClient, shouldRetry } from "./queryClient";

describe("createQueryClient", () => {
  it("fetches and mutates even when the browser reports offline", () => {
    const options = createQueryClient().getDefaultOptions();
    expect(options.queries?.networkMode).toBe("always");
    expect(options.mutations?.networkMode).toBe("always");
  });
});

describe("shouldRetry", () => {
  it("does not retry a 4xx answer", () => {
    expect(shouldRetry(0, new ApiError(404, "Not Found"))).toBe(false);
    expect(shouldRetry(0, new ApiError(422, "Invalid"))).toBe(false);
  });

  it("retries a 5xx answer and an unreachable server, up to the limit", () => {
    expect(shouldRetry(0, new ApiError(502, "Bad Gateway"))).toBe(true);
    expect(shouldRetry(1, new ApiError(0, "Cannot reach the server"))).toBe(
      true,
    );
    expect(shouldRetry(2, new ApiError(500, "Internal error"))).toBe(false);
  });

  it("retries a non-API error up to the limit", () => {
    expect(shouldRetry(0, new Error("boom"))).toBe(true);
    expect(shouldRetry(2, new Error("boom"))).toBe(false);
  });
});
