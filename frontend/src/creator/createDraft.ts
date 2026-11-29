import type { CreateCampaignRequest } from "@/api/client";
import { english, type Translate } from "@/i18n/messages";
import {
  draftRows,
  toDraftOffers,
  type DraftOffer,
} from "@/offers/draftOffers";
import { validateShares } from "@/offers/shares";

/** The two streams the Creator builds: a geo redirect and the offers everyone else is split across. */
export interface CreatorDraft {
  geo: string;
  url: string;
  offers: DraftOffer[];
}

export type CampaignField = Exclude<
  keyof CreateCampaignRequest,
  "geo_stream" | "offer_stream"
>;
export type CampaignFields = Record<CampaignField, string>;
export type CampaignErrors = Partial<Record<CampaignField | "streams", string>>;
export type StreamErrors = Partial<Record<"geo" | "url" | "offers", string>>;

interface StreamValidation {
  required: StreamErrors;
  immediate: StreamErrors;
}

export const EMPTY_CAMPAIGN: CampaignFields = {
  name: "",
  domain_id: "",
  group_id: "",
  traffic_source_id: "",
};

export function initialDraft(): CreatorDraft {
  return { geo: "", url: "https://google.com", offers: [] };
}

export function validateCampaign(
  fields: CampaignFields,
  t: Translate = english,
): CampaignErrors {
  const errors: CampaignErrors = {};
  if (!fields.name.trim()) {
    errors.name = t("Enter a name");
  }
  for (const field of ["domain_id", "group_id", "traffic_source_id"] as const) {
    if (fields[field] === "") {
      errors[field] = t("Choose one");
    }
  }
  return errors;
}

/**
 * Splits the draft's problems into `required` (shown once a submit was tried) and `immediate` (shown always).
 *
 * NOTE: `immediate` holds only share errors, which also block the submit button.
 */
export function validateStreams(
  draft: CreatorDraft,
  t: Translate = english,
): StreamValidation {
  const required: StreamErrors = {};
  const immediate: StreamErrors = {};
  if (!/^[A-Z]{2}$/.test(draft.geo)) {
    required.geo = t("Enter a two-letter country code, e.g. US");
  }
  const url = draft.url.trim();
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
    required.url = t("Enter an HTTP or HTTPS URL");
  }
  if (draft.offers.length === 0) {
    required.offers = t("Choose one");
  } else {
    const [issue] = validateShares(draftRows(draft), t);
    if (issue) {
      immediate.offers = issue.message;
    }
  }
  return { required, immediate };
}

export function toRequest(
  fields: CampaignFields,
  draft: CreatorDraft,
): CreateCampaignRequest {
  return {
    name: fields.name.trim(),
    domain_id: Number(fields.domain_id),
    group_id: Number(fields.group_id),
    traffic_source_id: Number(fields.traffic_source_id),
    geo_stream: { geo: draft.geo, url: draft.url.trim() },
    offer_stream: { offers: toDraftOffers(draftRows(draft)) },
  };
}
