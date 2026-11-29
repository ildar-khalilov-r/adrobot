import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";

import {
  ADROBOT_UNREACHABLE,
  ApiError,
  KEITARO_UNREACHABLE_PREFIX,
  NON_JSON_RESPONSE,
  type KeitaroStep,
} from "@/api/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n/language";
import { translator, type Language } from "@/i18n/messages";

export function Loading() {
  const { t } = useLanguage();
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {t("Loading…")}
    </p>
  );
}

const STEP_LABELS = {
  campaign: "Create campaign step",
  geo_stream: "Create geo stream step",
  offer_stream: "Create offer stream step",
  read_stream: "Read stream step",
  read_offers: "Read offers step",
  update_stream: "Update stream step",
} as const satisfies Record<KeitaroStep, string>;

export function errorSummary(error: Error, language: Language) {
  if (language === "en") {
    return error.message;
  }
  const t = translator(language);
  if (error instanceof ApiError && error.status === 0) {
    return error.message === ADROBOT_UNREACHABLE
      ? t(ADROBOT_UNREACHABLE)
      : t("Cannot reach the server");
  }
  if (error.message === NON_JSON_RESPONSE) {
    return t(NON_JSON_RESPONSE);
  }
  if (error.message.startsWith(KEITARO_UNREACHABLE_PREFIX)) {
    return t("Keitaro is unreachable: {detail}", {
      detail: error.message.slice(KEITARO_UNREACHABLE_PREFIX.length),
    });
  }
  const summary =
    error instanceof ApiError && !error.hasBody
      ? t("Request failed with status {status}", { status: error.status })
      : t("Request failed");
  return `${summary} · ${error.message}`;
}

/**
 * The failed Keitaro step of an `ApiError`, bold and localized; nothing for any other error.
 *
 * NOTE: English renders nothing, because the backend message already names the step.
 */
function StepPrefix({ error }: { error: Error }) {
  const { language, t } = useLanguage();
  const step = error instanceof ApiError ? error.step : undefined;
  if (!step || language === "en") {
    return null;
  }
  const stepLabel = Object.hasOwn(STEP_LABELS, step)
    ? STEP_LABELS[step]
    : undefined;
  return (
    <strong>
      {t("Step “{step}”:", {
        step: stepLabel ? t(stepLabel) : step,
      })}{" "}
    </strong>
  );
}

export function ErrorText({ error }: { error: Error }) {
  const { language } = useLanguage();
  return (
    <>
      <StepPrefix error={error} />
      {errorSummary(error, language)}
    </>
  );
}

export function ErrorMessage({
  error,
  onRetry,
}: {
  error: Error;
  onRetry?: () => void;
}) {
  const { t } = useLanguage();
  const fields = error instanceof ApiError ? error.fields : [];
  return (
    <Alert variant="destructive" className="space-y-2">
      <AlertDescription>
        <ErrorText error={error} />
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
          {t("Retry")}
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
