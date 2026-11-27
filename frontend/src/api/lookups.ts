import type { UseQueryResult } from "@tanstack/react-query";

import {
  describeFailure,
  type ApiError,
  type OfferOption,
  type Option,
  useDomains,
  useGroups,
  useOffers,
  useTrafficSources,
} from "@/api/client";

export interface LookupQueries {
  offers: UseQueryResult<OfferOption[], Error>;
  domains: UseQueryResult<Option[], Error>;
  groups: UseQueryResult<Option[], Error>;
  trafficSources: UseQueryResult<Option[], Error>;
}

export type Lookups =
  | { status: "pending" }
  | { status: "failed"; error: ApiError; retry: () => void }
  | {
      status: "ready";
      offers: OfferOption[];
      domains: Option[];
      groups: Option[];
      trafficSources: Option[];
    };

export function useCreatorLookups(): Lookups {
  return combineLookups({
    offers: useOffers(),
    domains: useDomains(),
    groups: useGroups(),
    trafficSources: useTrafficSources(),
  });
}

/** Reduces the four creator lookups to the one state the form renders from. */
export function combineLookups(queries: LookupQueries): Lookups {
  const all = [
    queries.offers,
    queries.domains,
    queries.groups,
    queries.trafficSources,
  ];
  // IMPORTANT: a failed background refetch that kept its data is not a failure.
  const failed = all.filter(
    (query) => query.isError && query.data === undefined,
  );
  const errors = failed.flatMap((query) =>
    query.error instanceof Error ? [query.error] : [],
  );
  if (failed.length > 0) {
    return {
      status: "failed",
      error: describeFailure(errors),
      retry: () => {
        for (const query of failed) {
          void query.refetch();
        }
      },
    };
  }
  const { offers, domains, groups, trafficSources } = queries;
  if (
    offers.data === undefined ||
    domains.data === undefined ||
    groups.data === undefined ||
    trafficSources.data === undefined
  ) {
    return { status: "pending" };
  }
  return {
    status: "ready",
    offers: offers.data,
    domains: domains.data,
    groups: groups.data,
    trafficSources: trafficSources.data,
  };
}
