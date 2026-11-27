import { describe, expect, it } from "vitest";

import { createdCampaignsPath, editorPath } from "./paths";

describe("editorPath", () => {
  it("builds the path-param editor route", () => {
    expect(editorPath(7)).toBe("/campaigns/7/edit");
  });
});

describe("createdCampaignsPath", () => {
  it("links the campaign list with the created filter", () => {
    expect(createdCampaignsPath()).toBe("/campaigns?filter=created");
  });
});
