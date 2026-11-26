import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CreatorPage } from "./CreatorPage";

type Handler = () => Response | Promise<Response>;

const LOOKUPS: Record<string, unknown> = {
  "/api/offers": [
    { id: 11, name: "Offer A", state: "active", country: ["US", "CA"] },
  ],
  "/api/domains": [{ id: 21, name: "dom.example" }],
  "/api/groups": [{ id: 31, name: "Group 1" }],
  "/api/traffic-sources": [{ id: 41, name: "Source 1" }],
};

function stubApi(
  overrides: Record<string, Handler> = {},
  create: Handler = () =>
    Response.json(
      { campaign_id: 7, geo_stream_id: 8, offer_stream_id: 9, name: "Spring" },
      { status: 201 },
    ),
) {
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const path = String(input);
    if (init?.method === "POST") {
      return Promise.resolve(create());
    }
    const handler = overrides[path];
    if (handler) {
      return Promise.resolve(handler());
    }
    return Promise.resolve(Response.json(LOOKUPS[path]));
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
        <CreatorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Name"), "  Spring ");
  await user.type(screen.getByLabelText("Geo code"), "us");
  await user.selectOptions(await screen.findByLabelText("Offer"), "11");
  await user.selectOptions(screen.getByLabelText("Domain"), "21");
  await user.selectOptions(screen.getByLabelText("Group"), "31");
  await user.selectOptions(screen.getByLabelText("Traffic source"), "41");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CreatorPage lookups", () => {
  it("shows loading while lookups are pending", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderPage();
    expect(screen.getAllByRole("status")).toHaveLength(4);
  });

  it("shows the error of a failed lookup", async () => {
    stubApi({
      "/api/domains": () =>
        Response.json({ error: "Keitaro unreachable" }, { status: 502 }),
    });
    renderPage();
    expect(
      within(await screen.findByRole("alert")).getByText("Keitaro unreachable"),
    ).toBeTruthy();
  });

  it("shows an empty message for an empty lookup", async () => {
    stubApi({ "/api/groups": () => Response.json([]) });
    renderPage();
    expect(await screen.findByText("No group options in Keitaro")).toBeTruthy();
  });

  it("lists the offer with its countries and state", async () => {
    stubApi();
    renderPage();
    expect(await screen.findByText("Offer A (US, CA) · active")).toBeTruthy();
  });

  it("shows every offer's state and disables the ones that are not active", async () => {
    stubApi({
      "/api/offers": () =>
        Response.json([
          { id: 11, name: "Offer A", state: "active", country: ["US"] },
          { id: 12, name: "Offer B", state: "archived", country: [] },
        ]),
    });
    renderPage();
    const active = await screen.findByRole<HTMLOptionElement>("option", {
      name: "Offer A (US) · active",
    });
    const archived = screen.getByRole<HTMLOptionElement>("option", {
      name: "Offer B · archived",
    });
    expect(active.disabled).toBe(false);
    expect(archived.disabled).toBe(true);
  });
});

describe("CreatorPage submit", () => {
  it("blocks an invalid form client-side without calling the API", async () => {
    const fetchMock = stubApi();
    const user = userEvent.setup();
    renderPage();
    await screen.findByLabelText("Offer");
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(screen.getByText("Enter a name")).toBeTruthy();
    expect(screen.getByText(/two-letter country code/)).toBeTruthy();
    expect(screen.getAllByText("Choose one")).toHaveLength(4);
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(false);
  });

  it("posts the request, disables the button while pending, then links to the editor", async () => {
    let finish: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const fetchMock = stubApi({}, () => pending);
    const user = userEvent.setup();
    renderPage();
    await fillValidForm(user);
    const button = screen.getByRole("button", { name: "Create campaign" });
    await user.click(button);

    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Creating…" })
          .hasAttribute("disabled"),
      ).toBe(true),
    );
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(post?.[0]).toBe("/api/campaigns");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      name: "Spring",
      geo: "US",
      offer_id: 11,
      domain_id: 21,
      group_id: 31,
      traffic_source_id: 41,
    });

    finish(
      Response.json(
        {
          campaign_id: 7,
          geo_stream_id: 8,
          offer_stream_id: 9,
          name: "Spring",
        },
        { status: 201 },
      ),
    );
    const link = await screen.findByRole("link", {
      name: "Open in the editor",
    });
    expect(link.getAttribute("href")).toBe("/editor?campaign=7");
    expect(
      screen
        .getByRole("link", { name: "View created campaigns" })
        .getAttribute("href"),
    ).toBe("/created");
  });

  it("shows server field errors inline for a 422", async () => {
    stubApi({}, () =>
      Response.json(
        {
          error: "Request validation failed",
          fields: [{ loc: ["body", "geo"], message: "Invalid country code" }],
        },
        { status: 422 },
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    const message = await screen.findByText("Invalid country code");
    expect(
      message.closest("div")?.contains(screen.getByLabelText("Geo code")),
    ).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe(
      "Request validation failed",
    );
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "  Spring ",
    );
  });

  it("names the failed step for a 502", async () => {
    stubApi({}, () =>
      Response.json(
        {
          error: "Creating the geo stream failed: boom",
          step: "geo_stream",
        },
        { status: 502 },
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("geo_stream");
    expect(alert.textContent).toContain("Creating the geo stream failed: boom");
    expect(screen.queryByRole("link")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Create campaign" })
        .hasAttribute("disabled"),
    ).toBe(false);
  });
});
