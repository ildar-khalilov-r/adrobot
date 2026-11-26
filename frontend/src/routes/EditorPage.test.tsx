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

type Handler = () => Response;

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

function renderEditor(url = "/editor?campaign=5") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: "/editor", element: <EditorPage /> },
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
    [null, null],
  ])("parses %j as %j", (value, expected) => {
    expect(parseCampaignId(value)).toBe(expected);
  });
});

describe("EditorPage states", () => {
  it("asks for a campaign when the parameter is missing", () => {
    renderEditor("/editor");
    expect(screen.getByText(/No campaign selected/)).toBeTruthy();
  });

  it("rejects an invalid campaign id without calling the API", () => {
    const fetchMock = stubApi({});
    renderEditor("/editor?campaign=abc");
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
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(screen.getByText(/Total 50% — must be 100%/)).toBeTruthy();
    expect(button("Save").disabled).toBe(true);
    expect(screen.getByText(/removed in this draft/)).toBeTruthy();

    await user.click(button("Discard"));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(screen.getByText("Total: 100%")).toBeTruthy();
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
    const picker = await screen.findByLabelText("Add an offer");
    expect(
      within(picker).queryByRole("option", { name: /Offer 1/ }),
    ).toBeNull();
    await user.selectOptions(picker, "3");
    expect(screen.getByRole("button", { name: "Remove Offer 3" })).toBeTruthy();
    expect(screen.getByText("Total: 100%")).toBeTruthy();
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
              { offer_id: 2, removed_at: "2026-11-20T10:00:00Z" },
              { offer_id: 3, removed_at: "2026-11-19T10:00:00Z" },
            ],
          ),
        ]),
      ),
    );
    renderEditor();
    await user.click(
      await screen.findByRole("button", { name: "Bring back Offer 2" }),
    );
    expect(screen.getByRole("button", { name: "Remove Offer 2" })).toBeTruthy();
    await user.click(button("Remove Offer 3 completely"));
    expect(
      screen.queryByRole("button", { name: "Bring back Offer 3" }),
    ).toBeNull();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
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
            [{ offer_id: 2, removed_at: "2026-11-26T10:00:00Z" }],
          ),
        ),
    });
    renderEditor();
    await removeOne(user);
    await user.click(button("Save"));
    await screen.findByText(/removed .*2026/);
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({
      offers: [{ offer_id: 1, share: 100, pinned: false }],
      removed: [2],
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
    expect(router.state.location.pathname).toBe("/editor");

    confirm.mockReturnValue(true);
    await act(() => router.navigate("/other"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/other"));
  });
});
