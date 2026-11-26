import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  CreatedCampaignItem,
  CreatedCampaignsPage as Page,
} from "@/api/client";

import { CreatedCampaignsPage } from "./CreatedCampaignsPage";

function page(overrides: Partial<Page>): Page {
  return { items: [], total: 0, offset: 0, limit: 20, ...overrides };
}

function row(id: number, name: string): CreatedCampaignItem {
  return {
    keitaro_campaign_id: id,
    created_at: "2026-11-01T10:00:00Z",
    name,
    state: "active",
    deleted: false,
  };
}

function stubPages(pages: Record<string, Page>) {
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
        <CreatedCampaignsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

function rowOf(element: HTMLElement): HTMLElement {
  const tableRow = element.closest<HTMLElement>("tr");
  if (tableRow === null) {
    throw new Error("element is not inside a table row");
  }
  return tableRow;
}

const FIRST = "/api/campaigns/created?offset=0&limit=20";
const SECOND = "/api/campaigns/created?offset=20&limit=20";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CreatedCampaignsPage", () => {
  it("shows loading while the request is pending", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderPage();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("shows the error of a failed request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          Response.json({ error: "Keitaro is down" }, { status: 502 }),
        ),
      ),
    );
    renderPage();
    expect(
      within(await screen.findByRole("alert")).getByText("Keitaro is down"),
    ).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
  });

  it("keeps Previous reachable on an empty page past the end", async () => {
    const user = userEvent.setup();
    stubPages({
      [FIRST]: page({ total: 21, items: [row(2, "Newer")] }),
      [SECOND]: page({ total: 21, offset: 20 }),
    });
    renderPage();

    await screen.findByText("Newer");
    await user.click(button("Next"));
    await screen.findByText("No campaigns on this page.");
    expect(screen.queryByRole("table")).toBeNull();
    expect(button("Previous").disabled).toBe(false);
  });

  it("keeps Previous reachable after an error on page 2 and Retry refetches", async () => {
    const user = userEvent.setup();
    let secondPageFails = true;
    const fetchMock = vi.fn<typeof fetch>((input) => {
      if (String(input) === FIRST) {
        return Promise.resolve(
          Response.json(page({ total: 21, items: [row(2, "Newer")] })),
        );
      }
      return Promise.resolve(
        secondPageFails
          ? Response.json({ error: "Keitaro is down" }, { status: 502 })
          : Response.json(
              page({ total: 21, offset: 20, items: [row(1, "Older")] }),
            ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    await screen.findByText("Newer");
    await user.click(button("Next"));
    await screen.findByRole("alert");
    expect(button("Previous").disabled).toBe(false);

    secondPageFails = false;
    await user.click(button("Retry"));
    await screen.findByText("Older");

    await user.click(button("Previous"));
    await screen.findByText("Newer");
  });

  it("goes back from an errored page 2 without retrying", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((input) =>
        Promise.resolve(
          String(input) === FIRST
            ? Response.json(page({ total: 21, items: [row(2, "Newer")] }))
            : Response.json({ error: "Keitaro is down" }, { status: 502 }),
        ),
      ),
    );
    renderPage();

    await screen.findByText("Newer");
    await user.click(button("Next"));
    await screen.findByRole("alert");
    await user.click(button("Previous"));
    expect(await screen.findByText("Newer")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names the table and the pager for assistive tech", async () => {
    stubPages({ [FIRST]: page({ total: 1, items: [row(1, "Only")] }) });
    renderPage();
    await screen.findByText("Only");
    expect(
      screen.getByRole("table", { name: "Created campaigns" }),
    ).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Pagination" })).toBeTruthy();
  });

  it("shows the empty state when nothing was created", async () => {
    stubPages({ [FIRST]: page({}) });
    renderPage();
    expect(
      await screen.findByText("Adrobot has not created any campaigns yet."),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lists live rows and a deleted one", async () => {
    stubPages({
      [FIRST]: page({
        total: 2,
        items: [
          row(545, "Spring"),
          {
            keitaro_campaign_id: 543,
            created_at: "2026-11-01T10:00:00Z",
            name: null,
            state: null,
            deleted: true,
          },
        ],
      }),
    });
    renderPage();

    const live = rowOf(await screen.findByText("Spring"));
    expect(within(live).getByText("active")).toBeTruthy();
    expect(
      within(live)
        .getByRole("link", { name: "Open in the editor" })
        .getAttribute("href"),
    ).toBe("/editor?campaign=545");

    const deleted = rowOf(screen.getByText("deleted in Keitaro"));
    expect(within(deleted).queryByRole("link")).toBeNull();
    expect(screen.getByText("1–2 of 2")).toBeTruthy();
  });

  it("pages with previous and next, disabled at the bounds", async () => {
    const user = userEvent.setup();
    const fetchMock = stubPages({
      [FIRST]: page({ total: 21, items: [row(2, "Newer")] }),
      [SECOND]: page({ total: 21, offset: 20, items: [row(1, "Older")] }),
    });
    renderPage();

    await screen.findByText("Newer");
    expect(button("Previous").disabled).toBe(true);
    expect(button("Next").disabled).toBe(false);

    await user.click(button("Next"));
    await screen.findByText("Older");
    expect(fetchMock).toHaveBeenLastCalledWith(SECOND, expect.anything());
    expect(button("Next").disabled).toBe(true);

    await user.click(button("Previous"));
    await screen.findByText("Newer");
    expect(button("Previous").disabled).toBe(true);
  });
});
