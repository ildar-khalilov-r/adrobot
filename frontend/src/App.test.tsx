import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("App routing", () => {
  it("redirects / to /campaigns so the Campaigns tab is highlighted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((input) =>
        Promise.resolve(
          String(input) === "/api/health"
            ? Response.json({ status: "ok" })
            : Response.json({ items: [], offset: 0, limit: 20 }),
        ),
      ),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/"]}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const tab = await screen.findByRole("link", { name: "Campaigns" });
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("link", { name: "Created" })).toBeNull();
  });
});
