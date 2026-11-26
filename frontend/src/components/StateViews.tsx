import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";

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
  return (
    <Alert variant="destructive" className="space-y-2">
      <AlertDescription>{error.message}</AlertDescription>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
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
  if (query.isError) {
    return (
      <ErrorMessage error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  if (props.isEmpty?.(query.data)) {
    return <EmptyState message={props.emptyMessage} />;
  }
  return <>{children(query.data)}</>;
}
