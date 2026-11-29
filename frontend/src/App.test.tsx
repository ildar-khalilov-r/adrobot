import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/api/queryClient";

import { App } from "./App";

afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  localStorage.removeItem("adrobot-language");
  document.documentElement.lang = "en";
});

function stubBackend(health: () => Promise<Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input) => {
      const path = String(input);
      if (path === "/api/health") {
        return health();
      }
      const body = path.startsWith("/api/campaigns?")
        ? { items: [], offset: 0, limit: 20 }
        : [];
      return Promise.resolve(Response.json(body));
    }),
  );
}

function renderApp(path = "/") {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("interface language", () => {
  it("keeps the Creator draft when switching languages and remembers the choice", async () => {
    stubBackend(() => Promise.resolve(Response.json({ status: "ok" })));
    const user = userEvent.setup();
    const view = renderApp("/creator");

    await user.type(screen.getByRole("textbox", { name: "Name" }), "Spring");
    await user.click(screen.getByRole("button", { name: "Русский" }));

    expect(document.documentElement.lang).toBe("ru");
    expect(
      screen.getByRole("button", { name: "Русский", pressed: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: "Название" }).value,
    ).toBe("Spring");

    view.unmount();
    renderApp();
    expect(
      await screen.findByRole("heading", { name: "Кампании" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "English" }));
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByRole("heading", { name: "Campaigns" })).toBeTruthy();
  });
});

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

  it("shows a red offline when the browser is offline and the health fetch rejects", async () => {
    onlineManager.setOnline(false);
    stubBackend(() => Promise.reject(new TypeError("Failed to fetch")));
    render(
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const badge = await screen.findByText("offline");
    expect(badge.className).toContain("text-destructive");
  });
});
