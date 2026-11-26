import { useQuery } from "@tanstack/react-query";

/** Mirrors `FieldError` in `backend/src/adrobot/api/error_handlers.py`. */
export interface FieldError {
  loc: (string | number)[];
  message: string;
}

/** Mirrors `ErrorBody` in `backend/src/adrobot/api/error_handlers.py`. */
export interface ErrorBody {
  error: string;
  fields?: FieldError[];
}

/** Mirrors `HealthResponse` in `backend/src/adrobot/api/health.py`. */
export interface Health {
  status: "ok";
}

export class ApiError extends Error {
  readonly status: number;
  readonly fields: FieldError[];

  constructor(status: number, message: string, fields: FieldError[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields;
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
      return new ApiError(response.status, body.error, body.fields);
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

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => apiGet<Health>("/health"),
  });
}
