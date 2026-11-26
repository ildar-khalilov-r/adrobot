import { describe, expect, it, vi } from "vitest";

import { ApiError, apiGet, apiPost } from "./client";

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn<typeof fetch>(() =>
    response instanceof Error
      ? Promise.reject(response)
      : Promise.resolve(response),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("apiGet", () => {
  it("returns the parsed body and calls the /api origin", async () => {
    const fetchMock = stubFetch(Response.json({ status: "ok" }));
    await expect(apiGet("/health")).resolves.toEqual({ status: "ok" });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/health");
  });

  it("throws ApiError carrying the backend error message and status", async () => {
    stubFetch(
      Response.json({ error: "Campaign 7 not found" }, { status: 404 }),
    );
    const failure = await apiGet("/campaigns/7").catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({
      status: 404,
      message: "Campaign 7 not found",
    });
  });

  it("falls back to the status text for a non-JSON error body", async () => {
    stubFetch(
      new Response("<html>bad gateway</html>", {
        status: 502,
        statusText: "Bad Gateway",
      }),
    );
    await expect(apiGet("/health")).rejects.toMatchObject({
      status: 502,
      message: "Bad Gateway",
    });
  });

  it("parses field errors from a validation response", async () => {
    stubFetch(
      Response.json(
        {
          error: "Request validation failed",
          fields: [{ loc: ["body", "shares", 0], message: "Too small" }],
        },
        { status: 422 },
      ),
    );
    const failure = await apiGet("/campaigns").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({
      status: 422,
      message: "Request validation failed",
      fields: [{ loc: ["body", "shares", 0], message: "Too small" }],
    });
  });

  it("has no fields when the error body omits them", async () => {
    stubFetch(Response.json({ error: "Gone" }, { status: 404 }));
    await expect(apiGet("/x")).rejects.toMatchObject({ fields: [] });
  });

  it("resolves undefined for an empty 204 body", async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(apiGet("/x")).resolves.toBeUndefined();
  });

  it("throws ApiError for a non-JSON success body", async () => {
    stubFetch(new Response("<html></html>", { status: 200 }));
    await expect(apiGet("/x")).rejects.toBeInstanceOf(ApiError);
  });

  it("carries the failed creation step", async () => {
    stubFetch(
      Response.json(
        { error: "x failed", step: "offer_stream" },
        { status: 502 },
      ),
    );
    await expect(apiPost("/campaigns", {})).rejects.toMatchObject({
      step: "offer_stream",
    });
  });

  it("apiPost sends a JSON body with the POST method", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }, { status: 201 }));
    await apiPost("/campaigns", { name: "a" });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: "POST",
      body: '{"name":"a"}',
      headers: { "Content-Type": "application/json" },
    });
  });

  it("reports an unreachable server as status 0", async () => {
    stubFetch(new TypeError("Failed to fetch"));
    await expect(apiGet("/health")).rejects.toMatchObject({
      status: 0,
      message: "Cannot reach the server",
    });
  });
});
