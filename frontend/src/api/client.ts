import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

/** Mirrors `FieldError` in `backend/src/adrobot/api/schemas.py`. */
export interface FieldError {
  loc: (string | number)[];
  message: string;
}

/** Mirrors `ErrorBody` in `backend/src/adrobot/api/schemas.py`. */
export interface ErrorBody {
  error: string;
  fields?: FieldError[];
  step?: KeitaroStep;
}

/** Mirrors `CreationStep` in `backend/src/adrobot/errors.py`. */
export type CreationStep = "campaign" | "geo_stream" | "offer_stream";

/** Mirrors `SaveStep` in `backend/src/adrobot/errors.py`. */
export type SaveStep = "read_stream" | "read_offers" | "update_stream";

/** Mirrors `KeitaroStep` in `backend/src/adrobot/errors.py`. */
export type KeitaroStep = CreationStep | SaveStep;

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

/** Mirrors `CampaignSummary` in `backend/src/adrobot/api/schemas.py`. */
export interface CampaignSummary {
  id: number;
  name: string;
  state: string;
}

/** Mirrors `CampaignsPage`; Keitaro reports no total, so there is none. */
export interface CampaignsPage {
  items: CampaignSummary[];
  offset: number;
  limit: number;
}

/** Mirrors `StreamOfferView`; `pinned_share` is set exactly when `pinned` is true. */
export interface StreamOfferView {
  offer_id: number;
  share: number;
  state: string;
  pinned: boolean;
  pinned_share: number | null;
}

export type RemovalOrigin = "editor" | "keitaro";

/** Mirrors `RemovedOfferView`; `removed_at` is an ISO 8601 UTC string. */
export interface RemovedOfferView {
  offer_id: number;
  removed_at: string;
  origin: RemovalOrigin;
  pinned_share: number | null;
}

/** Mirrors `StreamView`: a `landings` stream, its removed offers newest first. */
export interface StreamView {
  id: number;
  name: string;
  position: number;
  state: string;
  offers: StreamOfferView[];
  removed: RemovedOfferView[];
}

/** Mirrors `CampaignDetail` in `backend/src/adrobot/api/schemas.py`. */
export interface CampaignDetail {
  campaign: CampaignSummary;
  streams: StreamView[];
}

/** Mirrors `DraftOfferIn` in `backend/src/adrobot/api/schemas.py`. */
export interface DraftOfferIn {
  offer_id: number;
  share: number;
  pinned: boolean;
}

/** Mirrors `RemovedOfferIn`; `pinned_share` is the pin at the moment of removal, null if unpinned. */
export interface RemovedOfferIn {
  offer_id: number;
  pinned_share: number | null;
}

/** Mirrors `SaveStreamRequest`; each list holds at most 500 entries. */
export interface SaveStreamRequest {
  offers: DraftOfferIn[];
  removed: RemovedOfferIn[];
  removed_completely: number[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly fields: FieldError[];
  readonly step: KeitaroStep | undefined;
  readonly hasBody: boolean;

  /** `hasBody` is true when the response carried an `ErrorBody`, i.e. the Adrobot backend answered. */
  constructor(
    status: number,
    message: string,
    options: {
      fields?: FieldError[];
      step?: KeitaroStep;
      hasBody?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = options.fields ?? [];
    this.step = options.step;
    this.hasBody = options.hasBody ?? false;
  }
}

export type FailureKind = "server" | "keitaro";

/**
 * Only a 502 with an `ErrorBody` is Keitaro's failure relayed by the backend.
 *
 * NOTE: everything else (network error, proxy error page, our own 5xx) counts as the server being unreachable.
 */
export function failureKind(error: Error): FailureKind {
  return error instanceof ApiError && error.hasBody && error.status === 502
    ? "keitaro"
    : "server";
}

/** Collapses several lookup errors into one: "server" wins over "keitaro". */
export function describeFailure(errors: Error[]): ApiError {
  const server = errors.some((error) => failureKind(error) === "server");
  if (server || errors.length === 0) {
    return new ApiError(0, "Cannot reach the Adrobot server");
  }
  return new ApiError(
    502,
    `Keitaro is unreachable: ${errors[0]?.message ?? "unknown error"}`,
    { hasBody: true },
  );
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
      return new ApiError(response.status, body.error, {
        fields: body.fields,
        step: body.step,
        hasBody: true,
      });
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

export function apiPut<T>(path: string, body: unknown): Promise<T> {
  return request<T>("PUT", path, body);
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

export function useCampaigns(offset: number, limit: number) {
  return useQuery({
    queryKey: ["campaigns", offset, limit],
    queryFn: () =>
      apiGet<CampaignsPage>(`/campaigns?offset=${offset}&limit=${limit}`),
    placeholderData: keepPreviousData,
  });
}

const campaignKey = (campaignId: number) => ["campaign", campaignId] as const;

export function useCampaign(campaignId: number) {
  return useQuery({
    queryKey: campaignKey(campaignId),
    queryFn: () => apiGet<CampaignDetail>(`/campaigns/${campaignId}`),
  });
}

/** Saves one stream; on success the PUT response replaces that stream in the cached campaign. */
export function useSaveStream(campaignId: number, streamId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveStreamRequest) =>
      apiPut<StreamView>(`/streams/${streamId}/offers`, body),
    onSuccess: (saved) => {
      queryClient.setQueryData<CampaignDetail>(
        campaignKey(campaignId),
        (detail) =>
          detail && {
            ...detail,
            streams: detail.streams.map((stream) =>
              stream.id === saved.id ? saved : stream,
            ),
          },
      );
    },
  });
}

const HEALTH_POLL_MS = 10_000;

/** The backend health check, polled so the header follows the backend going offline and back. */
export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => apiGet<Health>("/health"),
    refetchInterval: HEALTH_POLL_MS,
    retry: false,
  });
}
