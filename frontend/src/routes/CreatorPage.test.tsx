import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LanguageContext } from "@/i18n/language";

import { CreatorPage } from "./CreatorPage";

type Handler = () => Response | Promise<Response>;

const LOOKUPS: Record<string, unknown> = {
  "/api/offers": [
    { id: 11, name: "Offer A", state: "active", country: ["US", "CA"] },
    { id: 12, name: "Offer B", state: "active", country: [] },
  ],
  "/api/domains": [{ id: 21, name: "dom.example" }],
  "/api/groups": [{ id: 31, name: "Group 1" }],
  "/api/traffic-sources": [{ id: 41, name: "Source 1" }],
};

const CREATED = {
  campaign_id: 7,
  name: "Spring",
  geo_stream_id: 8,
  offer_stream_id: 9,
};

function stubApi(
  overrides: Record<string, Handler> = {},
  create: Handler = () => Response.json(CREATED, { status: 201 }),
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

function renderPage(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CreatorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, client };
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
    expect(screen.getByLabelText("Name").matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("Traffic source").matches(":disabled")).toBe(
      true,
    );
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(post?.[0]).toBe("/api/campaigns");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      name: "Spring",
      domain_id: 21,
      group_id: 31,
      traffic_source_id: 41,
      geo_stream: { geo: "US", url: "https://google.com" },
      offer_stream: {
        offers: [{ offer_id: 11, share: 100, pinned: false }],
      },
    });

    finish(Response.json(CREATED, { status: 201 }));
    const link = await screen.findByRole("link", { name: "Edit" });
    expect(link.getAttribute("href")).toBe("/campaigns/7/edit");
    expect(screen.getByRole("status").textContent).toContain("#7");
    expect(
      screen
        .getByRole("link", { name: "View created campaigns" })
        .getAttribute("href"),
    ).toBe("/campaigns?filter=created");
  });

  it("keeps Create locked if the page reopens before a prior submission finishes", async () => {
    let finish: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const fetchMock = stubApi({}, () => pending);
    const user = userEvent.setup();
    const { client, unmount } = renderPage();
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    await screen.findByRole("button", { name: "Creating…" });
    unmount();

    renderPage(client);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Creating…" })
        .disabled,
    ).toBe(true);
    expect(screen.getByLabelText("Name").matches(":disabled")).toBe(true);

    finish(Response.json(CREATED, { status: 201 }));
    const button = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Create campaign",
    });
    expect(button.disabled).toBe(false);
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(1);
  });

  it("shows only the fixed pair and submits an edited redirect URL", async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi();
    renderPage();

    const streams = screen.getByRole("region", { name: "Streams" });
    expect(within(streams).getAllByRole("group")).toEqual([
      within(streams).getByRole("group", { name: "Geo stream" }),
      within(streams).getByRole("group", { name: "Offer stream" }),
    ]);
    expect(
      within(streams).queryByRole("button", {
        name: /(?:add|remove).*stream/i,
      }),
    ).toBeNull();

    await fillValidForm(user);
    const redirect = within(streams).getByLabelText("Redirect URL");
    await user.clear(redirect);
    await user.type(redirect, "https://example.org/lander");
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    await screen.findByRole("link", { name: "Edit" });
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body)).geo_stream).toEqual({
      geo: "US",
      url: "https://example.org/lander",
    });
  });

  it("rebalances shares, disables Create over 100 pinned, and submits the corrected pins", async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi();
    renderPage();
    await fillValidForm(user);
    await choose(user, "Offer", "Offer B · active");
    const fallback = within(
      screen.getByRole("group", { name: "Offer stream" }),
    );
    const create = screen.getByRole<HTMLButtonElement>("button", {
      name: "Create campaign",
    });
    await user.click(fallback.getByRole("checkbox", { name: "Pin Offer A" }));
    await user.click(fallback.getByRole("checkbox", { name: "Pin Offer B" }));
    const share = fallback.getByLabelText<HTMLInputElement>("Share of Offer A");
    await user.clear(share);
    await user.type(share, "70");
    expect(fallback.getByText(/Total 120%.*must be 100%/)).toBeTruthy();
    expect(create.disabled).toBe(true);

    await user.click(fallback.getByRole("checkbox", { name: "Pin Offer B" }));
    expect(create.disabled).toBe(false);
    await user.click(create);
    await screen.findByRole("link", { name: "Edit" });
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body)).offer_stream).toEqual({
      offers: [
        { offer_id: 11, share: 70, pinned: true },
        { offer_id: 12, share: 30, pinned: false },
      ],
    });
  });

  it("disables Create while a pinned share is emptied and re-enables it on blur", async () => {
    const user = userEvent.setup();
    stubApi();
    renderPage();
    await fillValidForm(user);
    const offers = within(screen.getByRole("group", { name: "Offer stream" }));
    const create = screen.getByRole<HTMLButtonElement>("button", {
      name: "Create campaign",
    });
    await user.click(offers.getByRole("checkbox", { name: "Pin Offer A" }));
    const share = offers.getByLabelText<HTMLInputElement>("Share of Offer A");
    expect(create.disabled).toBe(false);

    await user.clear(share);
    expect(screen.getByText(/whole number from 0 to 100/)).toBeTruthy();
    expect(
      screen.getByText("Create is disabled until this is fixed."),
    ).toBeTruthy();
    expect(create.disabled).toBe(true);

    await user.tab();
    expect(share.value).toBe("100");
    expect(
      screen.queryByText("Create is disabled until this is fixed."),
    ).toBeNull();
    expect(create.disabled).toBe(false);
  });

  it("folds the disabled note into one alert when a rejected share meets a stream error", async () => {
    const user = userEvent.setup();
    stubApi();
    renderPage();
    await fillValidForm(user);
    await choose(user, "Offer", "Offer B · active");
    const offers = within(screen.getByRole("group", { name: "Offer stream" }));
    await user.click(offers.getByRole("checkbox", { name: "Pin Offer A" }));
    await user.click(offers.getByRole("checkbox", { name: "Pin Offer B" }));
    const share = offers.getByLabelText<HTMLInputElement>("Share of Offer A");
    await user.clear(share);
    await user.type(share, "70");
    await user.clear(share);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(/Total 120%.*must be 100%/)).toBeTruthy();
    expect(
      within(alert).getByText("Create is disabled until this is fixed."),
    ).toBeTruthy();
    expect(screen.getAllByText(/Total 120%.*must be 100%/)).toHaveLength(1);
  });

  it("restores the share it had on focus, not the last valid keystroke, when an emptied one is blurred", async () => {
    const user = userEvent.setup();
    stubApi();
    renderPage();
    await fillValidForm(user);
    const offers = within(screen.getByRole("group", { name: "Offer stream" }));
    await user.click(offers.getByRole("checkbox", { name: "Pin Offer A" }));
    const share = offers.getByLabelText<HTMLInputElement>("Share of Offer A");

    await user.clear(share);
    await user.paste("40");
    await user.clear(share);
    await user.tab();
    expect(share.value).toBe("100");
  });

  it("re-enables Create when the offer with a rejected share is removed", async () => {
    const user = userEvent.setup();
    stubApi();
    renderPage();
    await fillValidForm(user);
    const offers = within(screen.getByRole("group", { name: "Offer stream" }));
    await user.click(offers.getByRole("checkbox", { name: "Pin Offer A" }));
    await user.clear(offers.getByLabelText("Share of Offer A"));
    const create = screen.getByRole<HTMLButtonElement>("button", {
      name: "Create campaign",
    });
    expect(create.disabled).toBe(true);

    // NOTE: fireEvent skips the blur a real click causes, so only the unmount can clear the entry.
    fireEvent.click(offers.getByRole("button", { name: "Remove Offer A" }));
    expect(offers.queryByLabelText("Share of Offer A")).toBeNull();
    expect(create.disabled).toBe(false);
  });

  it("shows server field errors inline for a 422", async () => {
    stubApi({}, () =>
      Response.json(
        {
          error: "Request validation failed",
          fields: [
            {
              loc: ["body", "geo_stream", "geo"],
              message: "Invalid country code",
            },
            {
              loc: ["body", "offer_stream", "offers", 0, "share"],
              message: "Share is too large",
            },
          ],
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
    const offerMessage = screen.getByText("Share is too large");
    expect(
      offerMessage
        .closest("fieldset")
        ?.contains(screen.getByRole("combobox", { name: "Offer" })),
    ).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe(
      "Request validation failed",
    );
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "  Spring ",
    );
  });

  it("shows a 422 on an unmapped stream field in the shared streams slot", async () => {
    stubApi({}, () =>
      Response.json(
        {
          error: "Request validation failed",
          fields: [
            {
              loc: ["body", "geo_stream", "kind"],
              message: "Extra inputs are not permitted",
            },
          ],
        },
        { status: 422 },
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    const message = await screen.findByText("Extra inputs are not permitted");
    expect(message.id).toBe("streams-error");
  });

  it("shows a 422 on an unmapped top-level body field in the shared streams slot", async () => {
    stubApi({}, () =>
      Response.json(
        {
          error: "Request validation failed",
          fields: [
            {
              loc: ["body", "streams"],
              message: "Extra inputs are not permitted",
            },
          ],
        },
        { status: 422 },
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    const message = await screen.findByText("Extra inputs are not permitted");
    expect(message.id).toBe("streams-error");
  });

  it.each([
    {
      step: "geo_stream",
      error: "Creating the geo stream failed: boom",
      failed: "Geo stream",
      other: "Offer stream",
    },
    {
      step: "offer_stream",
      error: "Creating the offer stream failed: boom",
      failed: "Offer stream",
      other: "Geo stream",
    },
  ])(
    "points at the $failed fieldset for a 502 on $step",
    async ({ step, error, failed, other }) => {
      stubApi({}, () => Response.json({ error, step }, { status: 502 }));
      const user = userEvent.setup();
      renderPage();
      await fillValidForm(user);
      await user.click(screen.getByRole("button", { name: "Create campaign" }));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe(error);
      expect(
        screen
          .getByRole("group", { name: failed })
          .getAttribute("aria-describedby"),
      ).toBe(alert.id);
      expect(
        screen
          .getByRole("group", { name: other })
          .getAttribute("aria-describedby"),
      ).toBeNull();
      expect(screen.queryByRole("link")).toBeNull();
      expect(
        screen
          .getByRole("button", { name: "Create campaign" })
          .hasAttribute("disabled"),
      ).toBe(false);
    },
  );

  it("shows the failed step label in Russian next to the backend message", async () => {
    const error = "Creating the offer stream failed: boom";
    stubApi({}, () =>
      Response.json({ error, step: "offer_stream" }, { status: 502 }),
    );
    const user = userEvent.setup();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const page = (language: "en" | "ru") => (
      <LanguageContext value={language}>
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <CreatorPage />
          </MemoryRouter>
        </QueryClientProvider>
      </LanguageContext>
    );
    const { rerender } = render(page("en"));
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "Create campaign" }));
    await screen.findByRole("alert");

    rerender(page("ru"));

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Этап «Создание потока офферов»:");
    expect(alert.textContent).toContain(error);
  });
});
