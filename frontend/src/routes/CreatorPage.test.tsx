import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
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

type User = ReturnType<typeof userEvent.setup>;

async function choose(user: User, label: string, optionName: string) {
  await user.click(await enabledTrigger(label));
  await user.click(await screen.findByRole("option", { name: optionName }));
}

async function fillValidForm(user: User) {
  await user.type(screen.getByLabelText("Name"), "  Spring ");
  await user.type(screen.getByLabelText("Geo code"), "us");
  await choose(user, "Offer", "Offer A (US, CA) · active");
  await choose(user, "Domain", "dom.example");
  await choose(user, "Group", "Group 1");
  await choose(user, "Traffic source", "Source 1");
}

const FIELD_LABELS = ["Offer", "Domain", "Group", "Traffic source"];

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
    expect(screen.getAllByRole("status")).toHaveLength(1);
    for (const label of FIELD_LABELS) {
      expect(
        (screen.getByRole("combobox", { name: label }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    }
  });

  it("disables Create while lookups load and enables it once ready", async () => {
    stubApi();
    renderPage();
    const create = screen.getByRole("button", { name: "Create campaign" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    await enabledTrigger("Offer");
    expect((create as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows an empty message for an empty lookup", async () => {
    stubApi({ "/api/groups": () => Response.json([]) });
    renderPage();
    expect(await screen.findByText("No group options in Keitaro")).toBeTruthy();
  });

  it("lists the offer with its countries and state", async () => {
    const user = userEvent.setup();
    stubApi();
    renderPage();
    await user.click(await enabledTrigger("Offer"));
    expect(
      await screen.findByRole("option", { name: "Offer A (US, CA) · active" }),
    ).toBeTruthy();
  });

  it("typing an offer id narrows the list to that offer", async () => {
    const user = userEvent.setup();
    stubApi({
      "/api/offers": () =>
        Response.json([
          { id: 11, name: "Offer A", state: "active", country: [] },
          { id: 12, name: "Offer B", state: "active", country: [] },
        ]),
    });
    renderPage();
    await user.click(await enabledTrigger("Offer"));
    await user.type(screen.getByPlaceholderText(/Search by id/), "12");
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Offer B · active",
    ]);
  });

  it("shows every offer's state and cannot choose one that is not active", async () => {
    const user = userEvent.setup();
    stubApi({
      "/api/offers": () =>
        Response.json([
          { id: 11, name: "Offer A", state: "active", country: ["US"] },
          { id: 12, name: "Offer B", state: "archived", country: [] },
        ]),
    });
    renderPage();
    await user.click(await enabledTrigger("Offer"));
    const archived = await screen.findByRole("option", {
      name: "Offer B · archived",
    });
    expect(archived.getAttribute("aria-disabled")).toBe("true");
    await user.click(archived);
    expect(
      screen.getByRole("option", { name: "Offer A (US) · active" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "Offer", expanded: true }),
    ).toBeTruthy();
  });
});

async function enabledTrigger(label: string) {
  const trigger = await screen.findByRole("combobox", { name: label });
  await waitFor(() =>
    expect((trigger as HTMLButtonElement).disabled).toBe(false),
  );
  return trigger;
}

describe("CreatorPage lookup failure", () => {
  function expectOneFormMessage(text: string) {
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toContain(text);
    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
    for (const label of FIELD_LABELS) {
      expect(
        (screen.getByRole("combobox", { name: label }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    }
    expect(
      screen
        .getByRole("button", { name: "Create campaign" })
        .hasAttribute("disabled"),
    ).toBe(true);
  }

  it("shows one server-unreachable message when every lookup rejects", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    renderPage();
    await screen.findByRole("alert");
    expectOneFormMessage("Cannot reach the Adrobot server");
  });

  it("shows the Keitaro variant for a 502 with an error body", async () => {
    stubApi({
      "/api/domains": () =>
        Response.json({ error: "Keitaro unreachable" }, { status: 502 }),
    });
    renderPage();
    await screen.findByRole("alert");
    expectOneFormMessage("Keitaro is unreachable: Keitaro unreachable");
  });

  it("prefers the server message when the failures are mixed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input) === "/api/domains"
          ? Promise.reject(new TypeError("Failed to fetch"))
          : Promise.resolve(
              Response.json({ error: "Keitaro unreachable" }, { status: 502 }),
            ),
      ),
    );
    renderPage();
    await screen.findByRole("alert");
    expectOneFormMessage("Cannot reach the Adrobot server");
  });

  it("swaps the failure alert for loading while the retry is in flight", async () => {
    let finish: (response: Response) => void = () => undefined;
    let first = true;
    stubApi({
      "/api/domains": () => {
        if (first) {
          first = false;
          return Response.json({ error: "down" }, { status: 502 });
        }
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      },
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    finish(Response.json([{ id: 21, name: "dom.example" }]));
    await enabledTrigger("Offer");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("retries only the failed lookups and restores the fields", async () => {
    let domainsUp = false;
    const fetchMock = stubApi({
      "/api/domains": () =>
        domainsUp
          ? Response.json([{ id: 21, name: "dom.example" }])
          : Response.json({ error: "down" }, { status: 502 }),
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("alert");
    const callsBefore = fetchMock.mock.calls.length;
    domainsUp = true;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await enabledTrigger("Offer");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Enter a name")).toBeNull();
    const retried = fetchMock.mock.calls.slice(callsBefore);
    expect(retried.map(([input]) => String(input))).toEqual(["/api/domains"]);
  });
});

describe("CreatorPage submit", () => {
  it("blocks an invalid form client-side without calling the API", async () => {
    const fetchMock = stubApi();
    const user = userEvent.setup();
    renderPage();
    await enabledTrigger("Offer");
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
    const link = await screen.findByRole("link", { name: "Edit" });
    expect(link.getAttribute("href")).toBe("/campaigns/7/edit");
    expect(
      screen
        .getByRole("link", { name: "View created campaigns" })
        .getAttribute("href"),
    ).toBe("/campaigns?filter=created");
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
