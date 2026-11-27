import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { ApiError } from "@/api/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function Loading() {
  return (
    <p role="status" className="text-sm text-muted-foreground">
      Loading…
    </p>
  );
}

export function ErrorMessage({
  error,
  onRetry,
}: {
  error: Error;
  onRetry?: () => void;
}) {
  const step = error instanceof ApiError ? error.step : undefined;
  const fields = error instanceof ApiError ? error.fields : [];
  return (
    <Alert variant="destructive" className="space-y-2">
      <AlertDescription>
        {step && <strong>Step “{step}”: </strong>}
        {error.message}
      </AlertDescription>
      {fields.length > 0 && (
        <ul className="list-disc pl-5 text-sm">
          {fields.map(({ loc, message }) => (
            <li key={`${loc.join(".")}:${message}`}>
              {loc.join(".")}: {message}
            </li>
          ))}
        </ul>
      )}
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </Alert>
  );
}

export function EmptyState({ message }: { message: string }) {
  return <p className="text-sm text-muted-foreground">{message}</p>;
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
  // IMPORTANT: a failed background refetch keeps the old data on screen, so unsaved drafts survive it.
  if (query.isError && query.data === undefined) {
    return (
      <ErrorMessage error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const data = query.data as T; // NOTE: here the query succeeded, or failed on a refetch and kept its data.
  if (props.isEmpty?.(data)) {
    return <EmptyState message={props.emptyMessage} />;
  }
  return <>{children(data)}</>;
}
