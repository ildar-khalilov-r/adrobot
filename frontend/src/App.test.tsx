import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubBackend(health: () => Promise<Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input) =>
      String(input) === "/api/health"
        ? health()
        : Promise.resolve(Response.json({ items: [], offset: 0, limit: 20 })),
    ),
  );
}

function renderApp() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("App routing", () => {
  it("redirects / to /campaigns so the Campaigns tab is highlighted", async () => {
    stubBackend(() => Promise.resolve(Response.json({ status: "ok" })));
    renderApp();

    const tab = await screen.findByRole("link", { name: "Campaigns" });
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("link", { name: "Created" })).toBeNull();
  });
});

describe("backend status", () => {
  it("shows a green ok when the health check answers", async () => {
    stubBackend(() => Promise.resolve(Response.json({ status: "ok" })));
    renderApp();

    const badge = await screen.findByText("ok");
    expect(badge.className).toContain("text-success");
  });

  it.each([
    [
      "the proxy answers 502",
      () => Promise.resolve(new Response("Bad Gateway", { status: 502 })),
    ],
    [
      "the network fails",
      () => Promise.reject(new TypeError("Failed to fetch")),
    ],
  ])("shows a red offline, with no error card, when %s", async (_, health) => {
    stubBackend(health);
    renderApp();

    const badge = await screen.findByText("offline");
    expect(badge.className).toContain("text-destructive");
    expect(screen.getByRole("banner").textContent).not.toMatch(
      /Bad Gateway|Retry/,
    );
  });
});
