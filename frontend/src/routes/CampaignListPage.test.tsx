import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  CampaignSummary,
  CampaignsPage,
  CreatedCampaignItem,
  CreatedCampaignsPage,
} from "@/api/client";

import { CampaignListPage } from "./CampaignListPage";

type AnyPage = CampaignsPage | CreatedCampaignsPage;

function campaign(id: number): CampaignSummary {
  return { id, name: `Campaign ${id}`, state: "active" };
}

function page(offset: number, items: CampaignSummary[]): CampaignsPage {
  return { items, offset, limit: 20 };
}

function createdPage(
  overrides: Partial<CreatedCampaignsPage>,
): CreatedCampaignsPage {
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

function stubPages(pages: Record<string, AnyPage>) {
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

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <p data-testid="location">{`${pathname}${search}`}</p>;
}

function renderPage(url = "/campaigns") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <CampaignListPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderCreated() {
  renderPage("/campaigns?filter=created");
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

function location(): string {
  return screen.getByTestId("location").textContent;
}

function rowOf(element: HTMLElement): HTMLElement {
  const tableRow = element.closest<HTMLElement>("tr");
  if (tableRow === null) {
    throw new Error("element is not inside a table row");
  }
  return tableRow;
}

const FIRST = "/api/campaigns?offset=0&limit=20";
const SECOND = "/api/campaigns?offset=20&limit=20";
const CREATED_FIRST = "/api/campaigns/created?offset=0&limit=20";
const CREATED_SECOND = "/api/campaigns/created?offset=20&limit=20";
const fullPage = Array.from({ length: 20 }, (_, index) => campaign(index + 1));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CampaignListPage, All filter", () => {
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

  it("lists campaigns, each with an Edit link named after its campaign", async () => {
    stubPages({ [FIRST]: page(0, [campaign(7), campaign(8)]) });
    renderPage();
    await screen.findByText("Campaign 7");
    const links = screen.getAllByRole("link", { name: /^Edit Campaign/ });
    expect(links.map((link) => link.textContent)).toEqual(["Edit", "Edit"]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/campaigns/7/edit",
      "/campaigns/8/edit",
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

describe("CampaignListPage, Created here filter", () => {
  it("shows loading while the request is pending", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderCreated();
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
    renderCreated();
    expect(
      within(await screen.findByRole("alert")).getByText("Keitaro is down"),
    ).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
  });

  it("keeps Previous reachable on an empty page past the end", async () => {
    const user = userEvent.setup();
    stubPages({
      [CREATED_FIRST]: createdPage({ total: 21, items: [row(2, "Newer")] }),
      [CREATED_SECOND]: createdPage({ total: 21, offset: 20 }),
    });
    renderCreated();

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
      if (String(input) === CREATED_FIRST) {
        return Promise.resolve(
          Response.json(createdPage({ total: 21, items: [row(2, "Newer")] })),
        );
      }
      return Promise.resolve(
        secondPageFails
          ? Response.json({ error: "Keitaro is down" }, { status: 502 })
          : Response.json(
              createdPage({ total: 21, offset: 20, items: [row(1, "Older")] }),
            ),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    renderCreated();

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
          String(input) === CREATED_FIRST
            ? Response.json(
                createdPage({ total: 21, items: [row(2, "Newer")] }),
              )
            : Response.json({ error: "Keitaro is down" }, { status: 502 }),
        ),
      ),
    );
    renderCreated();

    await screen.findByText("Newer");
    await user.click(button("Next"));
    await screen.findByRole("alert");
    await user.click(button("Previous"));
    expect(await screen.findByText("Newer")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names the table and the pager for assistive tech", async () => {
    stubPages({
      [CREATED_FIRST]: createdPage({ total: 1, items: [row(1, "Only")] }),
    });
    renderCreated();
    await screen.findByText("Only");
    expect(
      screen.getByRole("table", { name: "Created campaigns" }),
    ).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Pagination" })).toBeTruthy();
  });

  it("shows its own empty state when nothing was created", async () => {
    stubPages({ [CREATED_FIRST]: createdPage({}) });
    renderCreated();
    expect(
      await screen.findByText("No campaigns created here yet."),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lists live rows and a deleted one", async () => {
    stubPages({
      [CREATED_FIRST]: createdPage({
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
    renderCreated();

    const live = rowOf(await screen.findByText("Spring"));
    expect(within(live).getByText("active")).toBeTruthy();
    const link = within(live).getByRole("link", { name: "Edit Spring" });
    expect(link.textContent).toBe("Edit");
    expect(link.getAttribute("href")).toBe("/campaigns/545/edit");

    const deleted = rowOf(screen.getByText("deleted in Keitaro"));
    expect(within(deleted).queryByRole("link")).toBeNull();
    expect(screen.getByText("1–2 of 2")).toBeTruthy();
  });

  it("pages with previous and next, disabled at the bounds", async () => {
    const user = userEvent.setup();
    const fetchMock = stubPages({
      [CREATED_FIRST]: createdPage({ total: 21, items: [row(2, "Newer")] }),
      [CREATED_SECOND]: createdPage({
        total: 21,
        offset: 20,
        items: [row(1, "Older")],
      }),
    });
    renderCreated();

    await screen.findByText("Newer");
    expect(button("Previous").disabled).toBe(true);
    expect(button("Next").disabled).toBe(false);

    await user.click(button("Next"));
    await screen.findByText("Older");
    expect(fetchMock).toHaveBeenLastCalledWith(
      CREATED_SECOND,
      expect.anything(),
    );
    expect(button("Next").disabled).toBe(true);

    await user.click(button("Previous"));
    await screen.findByText("Newer");
    expect(button("Previous").disabled).toBe(true);
  });
});

describe("CampaignListPage filter", () => {
  it("defaults to All and marks it pressed", async () => {
    stubPages({ [FIRST]: page(0, [campaign(1)]) });
    renderPage();
    await screen.findByText("Campaign 1");
    expect(button("All").getAttribute("aria-pressed")).toBe("true");
    expect(button("Created here").getAttribute("aria-pressed")).toBe("false");
  });

  it("reads the filter from the URL", async () => {
    stubPages({
      [CREATED_FIRST]: createdPage({ total: 1, items: [row(1, "Mine")] }),
    });
    renderCreated();
    await screen.findByText("Mine");
    expect(button("Created here").getAttribute("aria-pressed")).toBe("true");
  });

  it("switches source and writes the filter to the URL, and back", async () => {
    const user = userEvent.setup();
    const fetchMock = stubPages({
      [FIRST]: page(0, [campaign(1)]),
      [CREATED_FIRST]: createdPage({ total: 1, items: [row(9, "Mine")] }),
    });
    renderPage();
    await screen.findByText("Campaign 1");

    await user.click(button("Created here"));
    await screen.findByText("Mine");
    expect(location()).toBe("/campaigns?filter=created");
    expect(fetchMock).toHaveBeenLastCalledWith(
      CREATED_FIRST,
      expect.anything(),
    );
    expect(screen.queryByText("Campaign 1")).toBeNull();

    await user.click(button("All"));
    await screen.findByText("Campaign 1");
    expect(location()).toBe("/campaigns");
  });

  it("resets paging to the first page when the filter changes", async () => {
    const user = userEvent.setup();
    const fetchMock = stubPages({
      [FIRST]: page(0, fullPage),
      [SECOND]: page(20, [campaign(21)]),
      [CREATED_FIRST]: createdPage({ total: 1, items: [row(9, "Mine")] }),
    });
    renderPage();
    await screen.findByText("Campaign 1");
    await user.click(button("Next"));
    await screen.findByText("Campaign 21");

    await user.click(button("Created here"));
    await screen.findByText("Mine");
    expect(fetchMock).toHaveBeenLastCalledWith(
      CREATED_FIRST,
      expect.anything(),
    );

    await user.click(button("All"));
    await screen.findByText("Campaign 1");
    expect(fetchMock).toHaveBeenLastCalledWith(FIRST, expect.anything());
    expect(button("Previous").disabled).toBe(true);
  });
});
