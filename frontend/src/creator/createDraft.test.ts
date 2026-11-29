import { describe, expect, it } from "vitest";

import { translator } from "@/i18n/messages";

import {
  EMPTY_CAMPAIGN,
  initialDraft,
  toRequest,
  validateCampaign,
  validateStreams,
  type CreatorDraft,
} from "./createDraft";

function draft(overrides: Partial<CreatorDraft> = {}): CreatorDraft {
  return {
    ...initialDraft(),
    geo: "US",
    offers: [{ offerId: 11, pin: null }],
    ...overrides,
  };
}

describe("initialDraft", () => {
  it("starts with an empty geo, the Google redirect and no offers", () => {
    expect(initialDraft()).toEqual({
      geo: "",
      url: "https://google.com",
      offers: [],
    });
  });

  it("returns a fresh draft each time", () => {
    expect(initialDraft().offers).not.toBe(initialDraft().offers);
  });
});

describe("validateStreams geo", () => {
  it("accepts a two-letter uppercase code", () => {
    expect(validateStreams(draft()).required.geo).toBeUndefined();
  });

  it.each(["", "u", "us", "Us", "USA", "U1", " U"])("rejects %j", (geo) => {
    expect(validateStreams(draft({ geo })).required.geo).toBe(
      "Enter a two-letter country code, e.g. US",
    );
  });
});

describe("validateStreams url", () => {
  it.each([
    "https://google.com",
    "http://example.org/path?q=1",
    "  https://example.org  ",
    "HTTPS://example.org",
  ])("accepts %j", (url) => {
    expect(validateStreams(draft({ url })).required.url).toBeUndefined();
  });

  it.each([
    "",
    "   ",
    "ftp://example.org",
    "google.com",
    "https://",
    "http://",
  ])("rejects %j", (url) => {
    expect(validateStreams(draft({ url })).required.url).toBe(
      "Enter an HTTP or HTTPS URL",
    );
  });
});

describe("validateStreams offers", () => {
  it("requires at least one offer, as a submit-time error", () => {
    const result = validateStreams(draft({ offers: [] }));
    expect(result.required.offers).toBe("Choose one");
    expect(result.immediate).toEqual({});
  });

  it("accepts an even split", () => {
    const result = validateStreams(
      draft({
        offers: [
          { offerId: 11, pin: null },
          { offerId: 12, pin: null },
        ],
      }),
    );
    expect(result).toEqual({ required: {}, immediate: {} });
  });

  it("flags pins totalling over 100 immediately", () => {
    const result = validateStreams(
      draft({
        offers: [
          { offerId: 11, pin: 70 },
          { offerId: 12, pin: 40 },
        ],
      }),
    );
    expect(result.immediate.offers).toBe("Total 110% — must be 100%");
    expect(result.required.offers).toBeUndefined();
  });

  it("flags a single pin over 100 as out of range", () => {
    const result = validateStreams(
      draft({ offers: [{ offerId: 11, pin: 101 }] }),
    );
    expect(result.immediate.offers).toBe(
      "Each share must be a whole number from 0 to 100",
    );
  });

  it("translates its messages", () => {
    const result = validateStreams(
      draft({ geo: "", offers: [{ offerId: 11, pin: 101 }] }),
      translator("ru"),
    );
    expect(result.required.geo).toBe(
      "Введите двухбуквенный код страны, например US",
    );
    expect(result.immediate.offers).toBe(
      "Каждая доля должна быть целым числом от 0 до 100",
    );
  });
});

describe("validateCampaign", () => {
  it("asks for a name and the three lookups", () => {
    expect(validateCampaign({ ...EMPTY_CAMPAIGN, name: "  " })).toEqual({
      name: "Enter a name",
      domain_id: "Choose one",
      group_id: "Choose one",
      traffic_source_id: "Choose one",
    });
  });

  it("passes a filled form", () => {
    expect(
      validateCampaign({
        name: "Spring",
        domain_id: "1",
        group_id: "2",
        traffic_source_id: "3",
      }),
    ).toEqual({});
  });
});

describe("toRequest", () => {
  const fields = {
    name: "  Spring ",
    domain_id: "21",
    group_id: "31",
    traffic_source_id: "41",
  };

  it("builds exactly the narrowed request shape", () => {
    expect(
      toRequest(
        fields,
        draft({
          url: "  https://example.org/lander ",
          offers: [
            { offerId: 11, pin: 70 },
            { offerId: 12, pin: null },
          ],
        }),
      ),
    ).toEqual({
      name: "Spring",
      domain_id: 21,
      group_id: 31,
      traffic_source_id: 41,
      geo_stream: { geo: "US", url: "https://example.org/lander" },
      offer_stream: {
        offers: [
          { offer_id: 11, share: 70, pinned: true },
          { offer_id: 12, share: 30, pinned: false },
        ],
      },
    });
  });

  it("has no kind, streams or stream ids", () => {
    const request = toRequest(fields, draft());
    expect(Object.keys(request).sort()).toEqual([
      "domain_id",
      "geo_stream",
      "group_id",
      "name",
      "offer_stream",
      "traffic_source_id",
    ]);
    expect(Object.keys(request.geo_stream)).toEqual(["geo", "url"]);
    expect(Object.keys(request.offer_stream)).toEqual(["offers"]);
  });
});
