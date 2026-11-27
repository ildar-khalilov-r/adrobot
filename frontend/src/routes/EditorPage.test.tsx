import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  CampaignDetail,
  OfferOption,
  StreamOfferView,
  StreamView,
} from "@/api/client";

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
): StreamView {
  return {
    id,
    name: `Stream ${id}`,
    position: 1,
    state: "active",
    offers,
    removed,
  };
}

function detail(streams: StreamView[]): CampaignDetail {
  return { campaign: { id: 5, name: "Spring", state: "active" }, streams };
}

const OFFERS: OfferOption[] = [1, 2, 3].map((id) => ({
  id,
  name: `Offer ${id}`,
  state: "active",
  country: [],
}));

const TWO_OFFERS = detail([stream(10, [offerView(1, 50), offerView(2, 50)])]);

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
const SAVE = "PUT /api/streams/10/offers";

function renderEditor(url = "/campaigns/5/edit") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: EDITOR_ROUTE, element: <EditorPage /> },
      { path: "/other", element: <p>Other page</p> },
    ],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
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
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

  it("shows the empty state for a campaign without landings streams", async () => {
    stubApi(loaded(detail([])));
    renderEditor();
    expect(await screen.findByText(/no landings streams to edit/)).toBeTruthy();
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
    const HISTORY = detail([
      stream(
        10,
        [offerView(1, 100)],
        [
          {
            offer_id: 2,
            removed_at: "2026-11-20T10:00:00Z",
            origin: "keitaro",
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
    ]);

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
    expect(await screen.findByText(/Step “update_stream”/)).toBeTruthy();
    expect(screen.getByText(/Keitaro rejected the update/)).toBeTruthy();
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
