import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";

/** Mirrors `FieldError` in `backend/src/adrobot/api/schemas.py`. */
export interface FieldError {
  loc: (string | number)[];
  message: string;
}

/** Mirrors `ErrorBody` in `backend/src/adrobot/api/schemas.py`. */
export interface ErrorBody {
  error: string;
  fields?: FieldError[];
  step?: CreationStep;
}

/** Mirrors `CreationStep` in `backend/src/adrobot/errors.py`. */
export type CreationStep = "campaign" | "geo_stream" | "offer_stream";

/** Mirrors `HealthResponse` in `backend/src/adrobot/api/health.py`. */
export interface Health {
  status: "ok";
}

/** Mirrors `Option` in `backend/src/adrobot/api/schemas.py`. */
export interface Option {
  id: number;
  name: string;
}

/** Mirrors `OfferOption` in `backend/src/adrobot/api/schemas.py`. */
export interface OfferOption {
  id: number;
  name: string;
  state: string;
  country: string[];
}

/** Mirrors `CreateCampaignRequest` in `backend/src/adrobot/api/schemas.py`. */
export interface CreateCampaignRequest {
  name: string;
  geo: string;
  offer_id: number;
  domain_id: number;
  group_id: number;
  traffic_source_id: number;
}

/** Mirrors `CampaignCreated` in `backend/src/adrobot/api/schemas.py`. */
export interface CampaignCreated {
  campaign_id: number;
  geo_stream_id: number;
  offer_stream_id: number;
  name: string;
}

/** Mirrors `CreatedCampaignItem`; `created_at` is an ISO 8601 UTC string, `name` and `state` are null when `deleted`. */
export interface CreatedCampaignItem {
  keitaro_campaign_id: number;
  created_at: string;
  name: string | null;
  state: string | null;
  deleted: boolean;
}

/** Mirrors `CreatedCampaignsPage` in `backend/src/adrobot/api/schemas.py`. */
export interface CreatedCampaignsPage {
  items: CreatedCampaignItem[];
  total: number;
  offset: number;
  limit: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly fields: FieldError[];
  readonly step: CreationStep | undefined;

  constructor(
    status: number,
    message: string,
    fields: FieldError[] = [],
    step?: CreationStep,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields;
    this.step = step;
  }
}

const API_BASE = "/api";

function isErrorBody(body: unknown): body is ErrorBody {
  return (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  );
}

async function toApiError(response: Response): Promise<ApiError> {
  const fallback =
    response.statusText || `Request failed with status ${response.status}`;
  try {
    const body: unknown = await response.json();
    if (isErrorBody(body)) {
      return new ApiError(response.status, body.error, body.fields, body.step);
    }
  } catch {
    // NOTE: a non-JSON error body (proxy or gateway page) falls back to the status text.
  }
  return new ApiError(response.status, fallback);
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server");
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const text = await response.text();
  if (text === "") {
    return undefined as T; // IMPORTANT: an empty body (204) yields undefined; the caller types it as void.
  }
  try {
    return JSON.parse(text) as T; // IMPORTANT: the caller names the response type; no runtime validation.
  } catch {
    throw new ApiError(
      response.status,
      "The server returned a non-JSON response",
    );
  }
}

export function apiGet<T>(path: string): Promise<T> {
  return request<T>("GET", path);
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>("POST", path, body);
}

export function useOffers() {
  return useQuery({
    queryKey: ["offers"],
    queryFn: () => apiGet<OfferOption[]>("/offers"),
  });
}

export function useDomains() {
  return useQuery({
    queryKey: ["domains"],
    queryFn: () => apiGet<Option[]>("/domains"),
  });
}

export function useGroups() {
  return useQuery({
    queryKey: ["groups"],
    queryFn: () => apiGet<Option[]>("/groups"),
  });
}

export function useTrafficSources() {
  return useQuery({
    queryKey: ["traffic-sources"],
    queryFn: () => apiGet<Option[]>("/traffic-sources"),
  });
}

export function useCreateCampaign() {
  return useMutation({
    mutationFn: (request: CreateCampaignRequest) =>
      apiPost<CampaignCreated>("/campaigns", request),
  });
}

export function useCreatedCampaigns(offset: number, limit: number) {
  return useQuery({
    queryKey: ["created-campaigns", offset, limit],
    queryFn: () =>
      apiGet<CreatedCampaignsPage>(
        `/campaigns/created?offset=${offset}&limit=${limit}`,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => apiGet<Health>("/health"),
  });
}
