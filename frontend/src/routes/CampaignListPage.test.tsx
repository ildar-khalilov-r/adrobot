import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CampaignSummary, CampaignsPage } from "@/api/client";

import { CampaignListPage } from "./CampaignListPage";

function campaign(id: number): CampaignSummary {
  return { id, name: `Campaign ${id}`, state: "active" };
}

function page(offset: number, items: CampaignSummary[]): CampaignsPage {
  return { items, offset, limit: 20 };
}

function stubPages(pages: Record<string, CampaignsPage>) {
  const fetchMock = vi.fn<typeof fetch>((input) => {
    const body = pages[String(input)];
    return Promise.resolve(
      body
        ? Response.json(body)
        : Response.json({ error: "no stub" }, { status: 500 }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CampaignListPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

const FIRST = "/api/campaigns?offset=0&limit=20";
const SECOND = "/api/campaigns?offset=20&limit=20";
const fullPage = Array.from({ length: 20 }, (_, index) => campaign(index + 1));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CampaignListPage", () => {
  it("shows loading while the request is pending", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderPage();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("shows the error of a failed request with a retry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          Response.json({ error: "Keitaro is down" }, { status: 502 }),
        ),
      ),
    );
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Keitaro is down")).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
  });

  it("shows the empty state and no pager when Keitaro has no campaigns", async () => {
    stubPages({ [FIRST]: page(0, []) });
    renderPage();
    expect(
      await screen.findByText("Keitaro has no campaigns yet."),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
  });

  it("lists campaigns, each linking to its editor", async () => {
    stubPages({ [FIRST]: page(0, [campaign(7), campaign(8)]) });
    renderPage();
    await screen.findByText("Campaign 7");
    const links = screen.getAllByRole("link", { name: "Open in the editor" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/editor?campaign=7",
      "/editor?campaign=8",
    ]);
    expect(screen.getByRole("table", { name: "Campaigns" })).toBeTruthy();
    expect(button("Next").disabled).toBe(true);
    expect(button("Previous").disabled).toBe(true);
  });

  it("pages forward on a full page and back again", async () => {
    const user = userEvent.setup();
    const fetchMock = stubPages({
      [FIRST]: page(0, fullPage),
      [SECOND]: page(20, [campaign(21)]),
    });
    renderPage();

    await screen.findByText("Campaign 1");
    expect(button("Next").disabled).toBe(false);

    await user.click(button("Next"));
    await screen.findByText("Campaign 21");
    expect(fetchMock).toHaveBeenLastCalledWith(SECOND, expect.anything());
    expect(button("Next").disabled).toBe(true);

    await user.click(button("Previous"));
    await screen.findByText("Campaign 1");
    expect(button("Previous").disabled).toBe(true);
  });

  it("keeps Previous reachable on an empty page after a full one", async () => {
    const user = userEvent.setup();
    stubPages({ [FIRST]: page(0, fullPage), [SECOND]: page(20, []) });
    renderPage();

    await screen.findByText("Campaign 1");
    await user.click(button("Next"));
    await screen.findByText("No campaigns at offset 20");
    expect(screen.getByText("No campaigns on this page.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(button("Next").disabled).toBe(true);
    expect(button("Previous").disabled).toBe(false);
  });
});
