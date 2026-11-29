import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "./client";

const MAX_RETRIES = 2;

/** Retries network and 5xx failures; a 4xx answer will not change on retry. */
export function shouldRetry(failureCount: number, error: Error): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < MAX_RETRIES;
}

/**
 * The app's one client.
 *
 * IMPORTANT: `networkMode: "always"` makes a browser that reports offline fail its fetch, which the
 * error states and the Backend badge show. The default `"online"` pauses the fetch and leaves the
 * screen on "Loading…".
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, networkMode: "always" },
      mutations: { networkMode: "always" },
    },
  });
}
