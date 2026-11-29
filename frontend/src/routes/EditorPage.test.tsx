import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/api/queryClient";
import type {
  CampaignDetail,
  OfferOption,
  StreamOfferView,
  StreamView,
} from "@/api/client";

import { LanguageContext } from "@/i18n/language";

import { EditorPage, parseCampaignId } from "./EditorPage";
import { EDITOR_ROUTE } from "./paths";

function offerView(id: number, share: number, pinned = false): StreamOfferView {
  return {
    offer_id: id,
    share,
    state: "active",
    pinned,
    pinned_share: pinned ? share : null,
  };
}

function stream(
  id: number,
  offers: StreamOfferView[],
  removed: StreamView["removed"] = [],
  fields: Partial<StreamView> = {},
): StreamView {
  return {
    id,
    name: `Stream ${id}`,
    position: 1,
    state: "active",
    type: "default",
    schema: "landings",
    action_type: null,
    action_payload: null,
    filters: [],
    offers,
    removed,
    ...fields,
  };
}

function detail(streams: StreamView[]): CampaignDetail {
  return {
    campaign: {
      id: 5,
      name: "Spring",
      state: "active",
      alias: "spring-alias",
      type: "position",
      domain: "https://spring.example",
      domain_id: 21,
      group: "Spring group",
      group_id: 31,
      traffic_source_id: 41,
      cost_type: "CPC",
      cost_value: "0.125",
      cost_currency: "USD",
      created_at: "2026-11-26T10:00:00Z",
      updated_at: "2026-11-27T10:00:00Z",
    },
    streams,
  };
}

const OFFERS: OfferOption[] = [1, 2, 3].map((id) => ({
  id,
  name: `Offer ${id}`,
  state: "active",
  country: [],
}));

const TWO_OFFERS = detail([stream(10, [offerView(1, 50), offerView(2, 50)])]);

const PINNED_PAIR = detail([
  stream(10, [
    offerView(1, 50, true),
    offerView(2, 30, true),
    offerView(3, 20),
  ]),
]);

type Handler = () => Response | Promise<Response>;

function stubApi(handlers: Record<string, Handler>) {
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const handler = handlers[`${init?.method ?? "GET"} ${String(input)}`];
    return Promise.resolve(
      handler
        ? handler()
        : Response.json({ error: "no stub" }, { status: 500 }),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const CAMPAIGN = "GET /api/campaigns/5";
const OFFER_LIST = "GET /api/offers";
const TRAFFIC_SOURCES = "GET /api/traffic-sources";
const SAVE = "PUT /api/streams/10/offers";

function renderEditor(
  url = "/campaigns/5/edit",
  language: "en" | "ru" = "en",
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const router = createMemoryRouter(
    [
      { path: EDITOR_ROUTE, element: <EditorPage /> },
      { path: "/other", element: <p>Other page</p> },
    ],
    { initialEntries: [url] },
  );
  render(
    <LanguageContext value={language}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </LanguageContext>,
  );
  return router;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

function loaded(campaign: CampaignDetail = TWO_OFFERS) {
  return {
    [CAMPAIGN]: () => Response.json(campaign),
    [OFFER_LIST]: () => Response.json(OFFERS),
    [TRAFFIC_SOURCES]: () => Response.json([{ id: 41, name: "Spring source" }]),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe("parseCampaignId", () => {
  it.each([
    ["5", 5],
    ["0", null],
    ["-3", null],
    ["abc", null],
    ["1.5", null],
    ["", null],
  ])("parses %j as %j", (value, expected) => {
    expect(parseCampaignId(value)).toBe(expected);
  });
});

describe("EditorPage states", () => {
  it("rejects an invalid campaign id without calling the API", () => {
    const fetchMock = stubApi({});
    renderEditor("/campaigns/abc/edit");
    expect(screen.getByText(/not a valid campaign id/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows loading while the campaign loads", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    renderEditor();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("shows a 404 through the shared error display", async () => {
    stubApi({
      [CAMPAIGN]: () =>
        Response.json({ error: "No such campaign" }, { status: 404 }),
    });
    renderEditor();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("No such campaign")).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("shows the error with Retry, not Loading, when the browser is offline and fetch rejects", async () => {
    onlineManager.setOnline(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const client = createQueryClient();
    client.setDefaultOptions({
      ...client.getDefaultOptions(),
      queries: { ...client.getDefaultOptions().queries, retry: false },
    });
    renderEditor("/campaigns/5/edit", "en", client);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("shows the campaign details and empty state for a campaign without streams", async () => {
    stubApi(loaded(detail([])));
    renderEditor();
    expect(
      await screen.findByText(/this campaign has no streams/i),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Spring" })).toBeTruthy();
  });

  it("shows the empty state for a stream without offers", async () => {
    stubApi(loaded(detail([stream(10, [])])));
    renderEditor();
    expect(await screen.findByText("This stream has no offers.")).toBeTruthy();
    expect(screen.getByText("Total: 0%")).toBeTruthy();
    expect(screen.getByText("No removed offers.")).toBeTruthy();
  });

  it("lists offers by name with their shares and a clean draft", async () => {
    stubApi(loaded());
    renderEditor();
    await screen.findByText("Offer 1");
    expect(screen.getByText("Total: 100%")).toBeTruthy();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(button("Save").disabled).toBe(true);
    expect(button("Discard").disabled).toBe(true);
  });
});

describe("EditorPage campaign and stream details", () => {
  it("shows campaign fields and resolves the traffic source name", async () => {
    stubApi(loaded(detail([])));
    renderEditor();
    const panel = await screen.findByLabelText("Campaign details");
    const details = within(panel);
    expect(details.getByRole("heading", { name: "Spring" })).toBeTruthy();
    await details.findByText("Spring source");

    for (const [label, value] of [
      ["ID", "5"],
      ["Alias", "spring-alias"],
      ["State", "active"],
      ["Type", "position"],
      ["Domain", "https://spring.example"],
      ["Domain ID", "21"],
      ["Group", "Spring group"],
      ["Group ID", "31"],
      ["Traffic source", "Spring source"],
      ["Traffic source ID", "41"],
      ["Cost", "0.125"],
    ] as const) {
      const term = details.getByText(label, { selector: "dt" });
      expect(term.nextElementSibling?.textContent).toContain(value);
    }
    const cost = details.getByText("Cost", {
      selector: "dt",
    }).nextElementSibling;
    expect(cost?.textContent).toContain("USD");
    expect(cost?.textContent).toContain("CPC");
    expect(
      Array.from(panel.querySelectorAll("time"), (time) => time.dateTime),
    ).toEqual(["2026-11-26T10:00:00Z", "2026-11-27T10:00:00Z"]);
  });

  it.each(["pending", "missing"])(
    "uses the source id while the lookup is %s",
    async (state) => {
      stubApi({
        ...loaded(detail([])),
        [TRAFFIC_SOURCES]: () =>
          state === "pending"
            ? new Promise<Response>(() => undefined)
            : Response.json([{ id: 999, name: "Another source" }]),
      });
      renderEditor();
      const panel = await screen.findByLabelText("Campaign details");
      const source = within(panel).getByText("Traffic source", {
        selector: "dt",
      });
      expect(source.nextElementSibling?.textContent).toContain("#41");
      expect(within(panel).queryByText("Another source")).toBeNull();
    },
  );

  it("renders every stream in position order with read-only redirect fields and editable offer filters", async () => {
    const geo = stream(44, [], [], {
      name: "Geo GB",
      state: "disabled",
      type: "regular",
      schema: "redirect",
      action_type: "http",
      action_payload: "https://google.com",
      filters: [{ name: "country", mode: "accept", payload: ["GB"] }],
    });
    const country = stream(45, [offerView(1, 100)], [], {
      name: "Offers CA",
      type: "regular",
      position: 2,
      filters: [{ name: "country", mode: "accept", payload: ["CA"] }],
    });
    const fallback = stream(10, [offerView(99, 100)], [], {
      name: "Offers",
      position: 3,
    });
    stubApi(loaded(detail([geo, country, fallback])));
    renderEditor();

    const redirect = within(await screen.findByLabelText("Stream Geo GB"));
    expect(redirect.getByRole("heading", { name: "Geo GB" })).toBeTruthy();
    expect(redirect.getByText("Redirect → https://google.com")).toBeTruthy();
    expect(redirect.getByText("Country: GB")).toBeTruthy();
    expect(redirect.getByText("disabled")).toBeTruthy();
    expect(redirect.getByText("regular")).toBeTruthy();
    expect(redirect.getByText("redirect", { exact: true })).toBeTruthy();
    expect(redirect.queryByRole("button")).toBeNull();
    expect(redirect.queryByRole("combobox")).toBeNull();
    expect(redirect.queryByRole("link")).toBeNull();

    const offers = within(screen.getByLabelText("Stream Offers CA"));
    expect(offers.getByText("Country: CA")).toBeTruthy();
    expect(offers.getByRole("button", { name: "Save" })).toBeTruthy();
    const namedOffer = await offers.findByRole("row", { name: /Offer 1.*#1/ });
    expect(namedOffer.textContent).toContain("Offer 1");
    const fallbackStream = within(screen.getByLabelText("Stream Offers"));
    expect(fallbackStream.getByText("Fallback (no filter)")).toBeTruthy();
    expect(fallbackStream.getByText("Offer #99")).toBeTruthy();

    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((node) => node.textContent),
    ).toEqual(["Spring", "Geo GB", "Offers CA", "Offers"]);
  });
});

describe("EditorPage editing", () => {
  it("marks the stream unsaved, blocks Save on a bad total and discards", async () => {
    const user = userEvent.setup();
    stubApi(
      loaded(detail([stream(10, [offerView(1, 50, true), offerView(2, 50)])])),
    );
    renderEditor();
    await screen.findByText("Offer 1");

    await user.click(button("Remove Offer 2"));
    expect(screen.getByText("Unsaved changes").className).toContain(
      "bg-warning",
    );
    expect(screen.getByText(/Total 50% — must be 100%/)).toBeTruthy();
    expect(button("Save").disabled).toBe(true);
    expect(screen.getByText("Removed in this draft")).toBeTruthy();

    await user.click(button("Discard"));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(screen.getByText("Total: 100%")).toBeTruthy();
  });

  it("notes the pin of a removed offer and restores it on Bring back", async () => {
    const user = userEvent.setup();
    stubApi(
      loaded(detail([stream(10, [offerView(1, 70, true), offerView(2, 30)])])),
    );
    renderEditor();
    await screen.findByText("Offer 1");

    await user.click(button("Remove Offer 1"));
    expect(
      screen.getByText("Removed in this draft · was pinned at 70%"),
    ).toBeTruthy();

    await user.click(button("Bring back Offer 1"));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: "Pin Offer 1" })
        .checked,
    ).toBe(true);
  });

  it("notes the pin of a saved history entry and blocks Save when it brings the total over 100", async () => {
    const user = userEvent.setup();
    stubApi(
      loaded(
        detail([
          stream(
            10,
            [offerView(1, 90, true), offerView(3, 10)],
            [
              {
                offer_id: 2,
                removed_at: "2026-11-20T10:00:00Z",
                origin: "editor",
                pinned_share: 30,
              },
            ],
          ),
        ]),
      ),
    );
    renderEditor();
    expect(
      await screen.findByText(/^Removed .*2026.* · was pinned at 30%$/),
    ).toBeTruthy();

    await user.click(
      await screen.findByRole("button", { name: "Bring back Offer 2" }),
    );
    expect(screen.getByText(/Total 120% — must be 100%/)).toBeTruthy();
    expect(button("Save").disabled).toBe(true);
  });

  it("rejects a typed pinned share that pushes the total over 100", async () => {
    const user = userEvent.setup();
    stubApi(
      loaded(
        detail([stream(10, [offerView(1, 60, true), offerView(2, 40, true)])]),
      ),
    );
    renderEditor();
    const input = await screen.findByLabelText("Share of Offer 2");
    await user.clear(input);
    await user.click(input);
    await user.paste("70");
    expect(screen.getByText(/would total 130/)).toBeTruthy();
    await user.tab();
    expect(
      screen.getByLabelText<HTMLInputElement>("Share of Offer 2").value,
    ).toBe("40");
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("disables Save while a typed pinned share is rejected and re-enables it on blur", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 2");
    await user.clear(input);
    await user.paste("40");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(button("Save").disabled).toBe(false);

    await user.clear(input);
    await user.paste("60");
    expect(input.value).toBe("60");
    expect(screen.getByText(/would total 110/)).toBeTruthy();
    expect(
      screen.getByText("Save is disabled until this is fixed."),
    ).toBeTruthy();
    expect(button("Save").disabled).toBe(true);

    await user.tab();
    expect(input.value).toBe("30");
    expect(
      screen.queryByText("Save is disabled until this is fixed."),
    ).toBeNull();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("restores the share it had on focus, not the last valid keystroke, when a rejected one is blurred", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 2");
    const saveBefore = button("Save").disabled;

    await user.click(input);
    await user.keyboard("{Control>}a{/Control}60");
    expect(input.value).toBe("60");
    expect(screen.getByText(/would total 110/)).toBeTruthy();

    await user.tab();
    expect(input.value).toBe("30");
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(button("Save").disabled).toBe(saveBefore);
  });

  it("restores the focus-time share on Escape while rejected", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 2");

    await user.click(input);
    await user.keyboard("{Control>}a{/Control}60");
    expect(button("Save").disabled).toBe(true);

    await user.keyboard("{Escape}");
    expect(input.value).toBe("30");
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("keeps a rejected share rejected when focus leaves to nothing, such as a click on the disabled Save", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 1");

    await user.click(screen.getByLabelText("Share of Offer 2"));
    await user.keyboard("{Control>}a{/Control}20");
    await user.click(input);
    await user.keyboard("{Control>}a{/Control}300");
    expect(button("Save").disabled).toBe(true);

    fireEvent.blur(input, { relatedTarget: null });
    expect(input.value).toBe("300");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(button("Save").disabled).toBe(true);
    expect(
      screen.getByText("Save is disabled until this is fixed."),
    ).toBeTruthy();
  });

  it("keeps the last valid total and adds no issue while a typed share is rejected", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input = await screen.findByLabelText("Share of Offer 2");

    await user.click(input);
    await user.keyboard("{Control>}a{/Control}20");
    expect(screen.getByText("Total: 100%")).toBeTruthy();

    await user.keyboard("{Control>}a{/Control}300");
    expect(screen.getByText("Total: 100%")).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(within(alert).queryAllByRole("listitem")).toEqual([]);
    expect(alert.textContent).toBe("Save is disabled until this is fixed.");
  });

  it("clears a rejected share left in the field when Discard resets the draft", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 2");

    await user.click(screen.getByLabelText("Share of Offer 1"));
    await user.keyboard("{Control>}a{/Control}40");
    await user.click(input);
    await user.keyboard("{Control>}a{/Control}300");
    fireEvent.blur(input, { relatedTarget: null });
    expect(input.value).toBe("300");
    expect(button("Save").disabled).toBe(true);

    fireEvent.click(button("Discard"));
    expect(
      screen.getByLabelText<HTMLInputElement>("Share of Offer 2").value,
    ).toBe("30");
    expect(
      screen.queryByText("Save is disabled until this is fixed."),
    ).toBeNull();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("keeps a valid edit after blur", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 2");

    await user.click(input);
    await user.keyboard("{Control>}a{/Control}20");
    await user.tab();
    expect(input.value).toBe("20");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(button("Save").disabled).toBe(false);
  });

  it("re-enables Save once a valid value replaces the rejected text", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 2");
    await user.clear(input);
    await user.paste("40");
    await user.clear(input);
    await user.paste("60");
    expect(button("Save").disabled).toBe(true);

    await user.clear(input);
    await user.paste("35");
    expect(input.value).toBe("35");
    expect(button("Save").disabled).toBe(false);
  });

  it("treats an emptied pinned share as rejected until blur", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input =
      await screen.findByLabelText<HTMLInputElement>("Share of Offer 2");
    await user.clear(input);
    await user.paste("40");
    await user.clear(input);
    expect(screen.getByText(/whole number from 0 to 100/)).toBeTruthy();
    expect(button("Save").disabled).toBe(true);

    await user.tab();
    expect(input.value).toBe("30");
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("re-enables Save when the offer with a rejected share is removed", async () => {
    const user = userEvent.setup();
    stubApi(loaded(PINNED_PAIR));
    renderEditor();
    const input = await screen.findByLabelText("Share of Offer 2");
    await user.clear(input);
    await user.paste("40");
    await user.clear(input);
    await user.paste("60");
    expect(button("Save").disabled).toBe(true);

    // NOTE: fireEvent skips the blur a real click causes, so only the unmount can clear the entry.
    fireEvent.click(button("Remove Offer 2"));
    expect(screen.queryByLabelText("Share of Offer 2")).toBeNull();
    expect(
      screen.queryByText("Save is disabled until this is fixed."),
    ).toBeNull();
    expect(button("Save").disabled).toBe(false);
  });

  it("shows why a pin is blocked as text tied to the checkbox", async () => {
    stubApi(
      loaded(
        detail([
          stream(10, [
            offerView(1, 60, true),
            offerView(2, 60, true),
            offerView(3, 0),
          ]),
        ]),
      ),
    );
    renderEditor();
    const checkbox = await screen.findByRole<HTMLInputElement>("checkbox", {
      name: "Pin Offer 3",
    });
    expect(checkbox.disabled).toBe(true);
    const hint = screen.getByText(/Pinned shares would total 120/);
    expect(checkbox.getAttribute("aria-describedby")).toBe(hint.id);
    expect(
      screen
        .getByRole<HTMLInputElement>("checkbox", { name: "Pin Offer 1" })
        .hasAttribute("aria-describedby"),
    ).toBe(false);
  });

  it("excludes offers already in the stream from the add picker", async () => {
    const user = userEvent.setup();
    stubApi(loaded());
    renderEditor();
    await user.click(
      await screen.findByRole("combobox", { name: "Add an offer" }),
    );
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Offer 3 · active",
    ]);
    await user.click(screen.getByRole("option", { name: "Offer 3 · active" }));
    expect(screen.getByRole("button", { name: "Remove Offer 3" })).toBeTruthy();
    expect(screen.getByText("Total: 100%")).toBeTruthy();
  });

  it("searches the add picker by id and by name", async () => {
    const user = userEvent.setup();
    stubApi(loaded(detail([stream(10, [offerView(1, 100)])])));
    renderEditor();
    await user.click(
      await screen.findByRole("combobox", { name: "Add an offer" }),
    );
    const search = screen.getByPlaceholderText(/Search by id/);
    await user.type(search, "3");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Offer 3 · active",
    ]);
    await user.clear(search);
    await user.type(search, "offer 2");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Offer 2 · active",
    ]);
  });

  it("brings back and removes completely from the removed section", async () => {
    const user = userEvent.setup();
    stubApi(
      loaded(
        detail([
          stream(
            10,
            [offerView(1, 100)],
            [
              {
                offer_id: 2,
                removed_at: "2026-11-20T10:00:00Z",
                origin: "editor",
                pinned_share: null,
              },
              {
                offer_id: 3,
                removed_at: "2026-11-19T10:00:00Z",
                origin: "editor",
                pinned_share: null,
              },
            ],
          ),
        ]),
      ),
    );
    renderEditor();
    await user.click(
      await screen.findByRole<HTMLButtonElement>("button", {
        name: "Bring back Offer 2",
      }),
    );
    expect(screen.getByRole("button", { name: "Remove Offer 2" })).toBeTruthy();
    await user.click(button("Remove Offer 3 completely"));
    expect(
      screen.queryByRole("button", { name: "Bring back Offer 3" }),
    ).toBeNull();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  describe("removal history origin", () => {
    const KEITARO_REMOVAL = {
      offer_id: 2,
      removed_at: "2026-11-20T10:00:00Z",
      origin: "keitaro",
      pinned_share: null,
    } satisfies StreamView["removed"][number];

    const HISTORY = detail([
      stream(
        10,
        [offerView(1, 100)],
        [
          KEITARO_REMOVAL,
          {
            offer_id: 3,
            removed_at: "2026-11-19T10:00:00Z",
            origin: "editor",
            pinned_share: null,
          },
        ],
      ),
    ]);

    it("shows an external removal on refocus without creating a local edit", async () => {
      const user = userEvent.setup();
      let campaign = TWO_OFFERS;
      stubApi({ ...loaded(), [CAMPAIGN]: () => Response.json(campaign) });
      const router = renderEditor();
      await screen.findByRole("button", { name: "Remove Offer 2" });

      campaign = detail([stream(10, [offerView(1, 50)], [KEITARO_REMOVAL])]);
      try {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
        await screen.findByRole("button", { name: "Bring back Offer 2" });
      } finally {
        focusManager.setFocused(undefined);
      }

      expect(
        screen.queryByRole("button", { name: "Remove Offer 2" }),
      ).toBeNull();
      expect(screen.queryByText("Unsaved changes")).toBeNull();
      expect(screen.getByText("Total: 50%")).toBeTruthy();
      expect(button("Save").disabled).toBe(true);
      expect(button("Discard").disabled).toBe(true);

      await user.click(button("Bring back Offer 2"));
      expect(screen.getByText("Unsaved changes")).toBeTruthy();
      expect(button("Save").disabled).toBe(false);
      await user.click(button("Discard"));
      expect(screen.getByText("Total: 50%")).toBeTruthy();
      expect(screen.queryByText("Unsaved changes")).toBeNull();
      await act(() => router.navigate("/other"));
      expect(screen.getByText("Other page")).toBeTruthy();
    });

    it("labels a Keitaro removal as noticed, with its help text", async () => {
      stubApi(loaded(HISTORY));
      renderEditor();
      const bringBack = await screen.findByRole<HTMLButtonElement>("button", {
        name: "Bring back Offer 2",
      });
      expect(
        screen.getByText(/^Removed in Keitaro · noticed .*2026/),
      ).toBeTruthy();
      expect(bringBack).toHaveProperty("disabled", false);
      expect(bringBack.getAttribute("aria-describedby")).not.toBeNull();
      const help = document.getElementById(
        bringBack.getAttribute("aria-describedby") ?? "",
      );
      expect(help?.textContent).toMatch(
        /Keitaro keeps no history, so this is when Adrobot first noticed it missing, not when it was removed/,
      );
    });

    it("shows the Keitaro help in a tooltip on the info icon", async () => {
      stubApi(loaded(HISTORY));
      renderEditor();
      const info = await screen.findByRole("button", {
        name: "About this time",
      });
      expect(screen.queryByRole("tooltip")).toBeNull();
      await userEvent.setup().hover(info);
      expect((await screen.findByRole("tooltip")).textContent).toMatch(
        /Keitaro keeps no history/,
      );
    });

    it("labels an editor removal as removed, with no Keitaro label", async () => {
      stubApi(loaded(HISTORY));
      renderEditor();
      const bringBack = await screen.findByRole<HTMLButtonElement>("button", {
        name: "Bring back Offer 3",
      });
      expect(screen.getAllByText(/^Removed in Keitaro/)).toHaveLength(1);
      expect(screen.getByText(/^Removed (?!in ).*2026/)).toBeTruthy();
      expect(bringBack.getAttribute("aria-describedby")).toBeNull();
    });

    it("disables Bring back, with its reason, for an offer missing from Keitaro", async () => {
      const gone = detail([
        stream(
          10,
          [offerView(1, 100)],
          [
            {
              offer_id: 99,
              removed_at: "2026-11-20T10:00:00Z",
              origin: "keitaro",
              pinned_share: null,
            },
          ],
        ),
      ]);
      stubApi(loaded(gone));
      renderEditor();
      const bringBack = await screen.findByRole<HTMLButtonElement>("button", {
        name: "Bring back Offer #99",
      });
      await waitFor(() => expect(bringBack.disabled).toBe(true));
      expect(
        screen.getByText("Offer no longer exists in Keitaro"),
      ).toBeTruthy();
    });

    const WITH_GONE_OFFER = detail([
      stream(
        10,
        [offerView(1, 100)],
        [
          {
            offer_id: 99,
            removed_at: "2026-11-20T10:00:00Z",
            origin: "editor",
            pinned_share: null,
          },
        ],
      ),
    ]);

    it("keeps Bring back enabled while the offer list is still loading", async () => {
      let answerOffers: (response: Response) => void = () => undefined;
      const offersPending = new Promise<Response>((resolve) => {
        answerOffers = resolve;
      });
      stubApi({
        [CAMPAIGN]: () => Response.json(WITH_GONE_OFFER),
        [OFFER_LIST]: () => offersPending,
      });
      renderEditor();
      const bringBack = await screen.findByRole<HTMLButtonElement>("button", {
        name: "Bring back Offer #99",
      });
      expect(bringBack.disabled).toBe(false);
      expect(
        screen.queryByText("Offer no longer exists in Keitaro"),
      ).toBeNull();

      await act(async () => {
        answerOffers(Response.json(OFFERS));
        await offersPending;
      });
      await waitFor(() =>
        expect(button("Bring back Offer #99").disabled).toBe(true),
      );
    });

    it("keeps Bring back enabled when the offer list has failed", async () => {
      stubApi({
        [CAMPAIGN]: () => Response.json(WITH_GONE_OFFER),
        [OFFER_LIST]: () => Response.json({ error: "down" }, { status: 502 }),
      });
      renderEditor();
      await screen.findByText(/down/);
      const bringBack = button("Bring back Offer #99");
      expect(bringBack.disabled).toBe(false);
      expect(
        screen.queryByText("Offer no longer exists in Keitaro"),
      ).toBeNull();
    });
  });
});

describe("EditorPage saving", () => {
  async function removeOne(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByText("Offer 1");
    await user.click(button("Remove Offer 2"));
    expect(screen.getByText("Total: 100%")).toBeTruthy();
  }

  it("sends the draft, clears the badge and shows the saved stream", async () => {
    const user = userEvent.setup();
    const fetchMock = stubApi({
      ...loaded(detail([stream(10, [offerView(1, 50), offerView(2, 50)])])),
      [SAVE]: () =>
        Response.json(
          stream(
            10,
            [offerView(1, 100)],
            [
              {
                offer_id: 2,
                removed_at: "2026-11-26T10:00:00Z",
                origin: "editor",
                pinned_share: null,
              },
            ],
          ),
        ),
    });
    renderEditor();
    await removeOne(user);
    await user.click(button("Save"));
    await screen.findByText(/^Removed .*2026/);
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({
      offers: [{ offer_id: 1, share: 100, pinned: false }],
      removed: [{ offer_id: 2, pinned_share: null }],
      removed_completely: [],
    });
  });

  describe("save confirmation", () => {
    const saved = stream(10, [offerView(1, 100)]);
    const two = detail([
      stream(10, [offerView(1, 50), offerView(2, 50)]),
      stream(11, [offerView(1, 50), offerView(2, 50)]),
    ]);

    async function saveFirstStream(
      user: ReturnType<typeof userEvent.setup>,
      language: "en" | "ru" = "en",
    ) {
      stubApi({ ...loaded(two), [SAVE]: () => Response.json(saved) });
      renderEditor("/campaigns/5/edit", language);
      const ru = language === "ru";
      const card = within(
        await screen.findByLabelText(
          ru ? "Поток Stream 10" : "Stream Stream 10",
        ),
      );
      await user.click(
        await card.findByRole("button", {
          name: ru ? "Удалить «Offer 2»" : "Remove Offer 2",
        }),
      );
      await user.click(
        card.getByRole("button", { name: ru ? "Сохранить" : "Save" }),
      );
      return card;
    }

    it("shows Saved on the saved stream only", async () => {
      const user = userEvent.setup();
      const card = await saveFirstStream(user);
      const badge = await card.findByText("Saved");
      expect(badge.className).toContain("text-success");
      expect(badge.closest("[role=status]")).toBeTruthy();
      expect(card.queryByText("Unsaved changes")).toBeNull();
      const other = within(screen.getByLabelText("Stream Stream 11"));
      expect(other.getByRole("status").textContent).toBe("");
    });

    it("replaces Saved with Unsaved changes on the next edit", async () => {
      const user = userEvent.setup();
      const card = await saveFirstStream(user);
      await card.findByText("Saved");

      await user.click(card.getByRole("button", { name: "Remove Offer 1" }));
      expect(card.getByText("Unsaved changes")).toBeTruthy();
      expect(card.queryByText("Saved")).toBeNull();
    });

    it("shows neither badge after an edit is discarded", async () => {
      const user = userEvent.setup();
      const card = await saveFirstStream(user);
      await card.findByText("Saved");

      await user.click(card.getByRole("button", { name: "Remove Offer 1" }));
      await user.click(card.getByRole("button", { name: "Discard" }));
      expect(card.queryByText("Unsaved changes")).toBeNull();
      expect(card.queryByText("Saved")).toBeNull();
    });

    async function refocus() {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    }

    it("keeps Saved when a refetch returns identical data", async () => {
      const user = userEvent.setup();
      let campaign = two;
      const fetchMock = stubApi({
        ...loaded(),
        [CAMPAIGN]: () => Response.json(campaign),
        [SAVE]: () => Response.json(saved),
      });
      renderEditor();
      const card = within(await screen.findByLabelText("Stream Stream 10"));
      await user.click(
        await card.findByRole("button", { name: "Remove Offer 2" }),
      );
      await user.click(card.getByRole("button", { name: "Save" }));
      await card.findByText("Saved");

      campaign = detail([saved, two.streams[1] as StreamView]);
      const campaignGets = () =>
        fetchMock.mock.calls.filter(
          ([url]) => String(url) === "/api/campaigns/5",
        ).length;
      try {
        await refocus();
        await waitFor(() => expect(campaignGets()).toBe(2));
      } finally {
        focusManager.setFocused(undefined);
      }
      expect(card.getByText("Saved")).toBeTruthy();
      expect(card.queryByText("Unsaved changes")).toBeNull();
    });

    it("drops Saved when a refetch changes the saved stream elsewhere", async () => {
      const user = userEvent.setup();
      let campaign = two;
      stubApi({
        ...loaded(),
        [CAMPAIGN]: () => Response.json(campaign),
        [SAVE]: () => Response.json(saved),
      });
      renderEditor();
      const card = within(await screen.findByLabelText("Stream Stream 10"));
      await user.click(
        await card.findByRole("button", { name: "Remove Offer 2" }),
      );
      await user.click(card.getByRole("button", { name: "Save" }));
      await card.findByText("Saved");

      campaign = detail([
        stream(10, [offerView(1, 60), offerView(3, 40)]),
        two.streams[1] as StreamView,
      ]);
      try {
        await refocus();
        await screen.findByText("Offer 3");
      } finally {
        focusManager.setFocused(undefined);
      }
      await waitFor(() => expect(card.queryByText("Saved")).toBeNull());
      expect(card.queryByText("Unsaved changes")).toBeNull();
    });

    it("shows the error and no Saved when the save fails", async () => {
      const user = userEvent.setup();
      stubApi({
        ...loaded(two),
        [SAVE]: () =>
          Response.json({ error: "Keitaro is down" }, { status: 502 }),
      });
      renderEditor();
      const card = within(await screen.findByLabelText("Stream Stream 10"));
      await user.click(
        await card.findByRole("button", { name: "Remove Offer 2" }),
      );
      await user.click(card.getByRole("button", { name: "Save" }));
      expect(await card.findByText(/Keitaro is down/)).toBeTruthy();
      expect(card.queryByText("Saved")).toBeNull();
      expect(card.getByText("Unsaved changes")).toBeTruthy();
    });

    it("shows the Russian text", async () => {
      const user = userEvent.setup();
      const card = await saveFirstStream(user, "ru");
      expect(await card.findByText("Сохранено")).toBeTruthy();
    });
  });

  it("shows a 422 with its field errors and keeps the draft", async () => {
    const user = userEvent.setup();
    stubApi({
      ...loaded(),
      [SAVE]: () =>
        Response.json(
          {
            error: "The draft breaks a share rule",
            fields: [
              {
                loc: ["body", "offers", 0, "share"],
                message: "Must total 100",
              },
            ],
          },
          { status: 422 },
        ),
    });
    renderEditor();
    await removeOne(user);
    await user.click(button("Save"));
    const alert = await screen.findByText("The draft breaks a share rule");
    expect(alert).toBeTruthy();
    expect(
      screen.getByText(/body\.offers\.0\.share: Must total 100/),
    ).toBeTruthy();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(button("Save").disabled).toBe(false);
  });

  it("shows a 409 and keeps the draft", async () => {
    const user = userEvent.setup();
    stubApi({
      ...loaded(),
      [SAVE]: () =>
        Response.json({ error: "Offer 1 appears twice" }, { status: 409 }),
    });
    renderEditor();
    await removeOne(user);
    await user.click(button("Save"));
    expect(await screen.findByText("Offer 1 appears twice")).toBeTruthy();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("shows a 502 with the failing step and keeps the draft", async () => {
    const user = userEvent.setup();
    stubApi({
      ...loaded(),
      [SAVE]: () =>
        Response.json(
          { error: "Keitaro rejected the update", step: "update_stream" },
          { status: 502 },
        ),
    });
    renderEditor();
    await removeOne(user);
    await user.click(button("Save"));
    expect(await screen.findByText(/Keitaro rejected the update/)).toBeTruthy();
    expect(screen.queryByText(/Step “/)).toBeNull();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("asks before leaving with unsaved changes and stays when declined", async () => {
    const user = userEvent.setup();
    stubApi(loaded());
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const router = renderEditor();
    await removeOne(user);

    await act(() => router.navigate("/other"));
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(router.state.location.pathname).toBe("/campaigns/5/edit");

    confirm.mockReturnValue(true);
    await act(() => router.navigate("/other"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/other"));
  });
});
