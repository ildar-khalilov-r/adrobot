import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";

export function Loading() {
  return (
    <p role="status" className="state state-loading">
      Loading…
    </p>
  );
}

export function ErrorMessage({ error }: { error: Error }) {
  return (
    <p role="alert" className="state state-error">
      {error.message}
    </p>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <p className="state state-empty">{message}</p>;
}

type EmptyProps<T> =
  | { isEmpty: (data: T) => boolean; emptyMessage: string }
  | { isEmpty?: never; emptyMessage?: never };

type QueryBoundaryProps<T> = EmptyProps<T> & {
  query: UseQueryResult<T, Error>;
  children: (data: T) => ReactNode;
};

export function QueryBoundary<T>(props: QueryBoundaryProps<T>) {
  const { query, children } = props;
  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <ErrorMessage error={query.error} />;
  }
  if (props.isEmpty?.(query.data)) {
    return <EmptyState message={props.emptyMessage} />;
  }
  return <>{children(query.data)}</>;
}
