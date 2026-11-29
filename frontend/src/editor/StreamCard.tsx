import type { StreamView } from "@/api/client";
import type { Translate } from "@/i18n/messages";
import { StateBadge } from "@/components/StateBadge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { useLanguage } from "@/i18n/language";

import { DetailsList } from "./DetailsList";
import { streamFilters } from "./streamFilters";

function streamAction(
  { schema, action_type, action_payload }: StreamView,
  t: Translate,
): string {
  const action =
    schema === "redirect" && action_type === "http"
      ? t("Redirect")
      : action_type;
  return [action, action_payload].filter(Boolean).join(" → ") || "—";
}

export function StreamCard({ stream }: { stream: StreamView }) {
  const { t } = useLanguage();
  const details = [
    { label: t("Position"), value: stream.position },
    { label: t("State"), value: <StateBadge state={stream.state} /> },
    { label: t("Type"), value: stream.type },
    { label: t("Schema"), value: stream.schema },
    { label: t("Filters"), value: streamFilters(stream, t) },
    { label: t("Action"), value: streamAction(stream, t) },
  ];

  return (
    <Card role="region" aria-label={t("Stream {name}", { name: stream.name })}>
      <CardHeader>
        <CardTitle>{stream.name}</CardTitle>
        <CardDescription>
          {t("Stream {name}", { name: stream.id })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DetailsList fields={details} />
      </CardContent>
    </Card>
  );
}
