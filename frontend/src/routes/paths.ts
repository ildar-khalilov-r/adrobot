import { generatePath } from "react-router-dom";

export const EDITOR_ROUTE = "/campaigns/:id/edit";

export const FILTER_PARAM = "filter";
export const CREATED_FILTER = "created";

/** The editor URL of one campaign. */
export function editorPath(campaignId: number): string {
  return generatePath(EDITOR_ROUTE, { id: String(campaignId) });
}

/** The campaign list narrowed to the campaigns this app created. */
export function createdCampaignsPath(): string {
  return `/campaigns?${new URLSearchParams({ [FILTER_PARAM]: CREATED_FILTER })}`;
}
