import { useTrafficSources, type CampaignInfo } from "@/api/client";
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

export function CampaignDetails({ campaign }: { campaign: CampaignInfo }) {
  const { language, t } = useLanguage();
  const title = t("Campaign details");
  const trafficSources = useTrafficSources();
  const source = trafficSources.data?.find(
    (option) => option.id === campaign.traffic_source_id,
  );
  const details = [
    { label: "ID", value: `#${campaign.id}` },
    { label: t("Alias"), value: campaign.alias },
    { label: t("State"), value: <StateBadge state={campaign.state} /> },
    { label: t("Type"), value: campaign.type },
    { label: t("Domain"), value: campaign.domain ?? "—" },
    {
      label: t("Domain ID"),
      value: campaign.domain_id === null ? "—" : `#${campaign.domain_id}`,
    },
    { label: t("Group"), value: campaign.group },
    { label: t("Group ID"), value: `#${campaign.group_id}` },
    {
      label: t("Traffic source"),
      value: source?.name ?? `#${campaign.traffic_source_id}`,
    },
    ...(source
      ? [
          {
            label: t("Traffic source ID"),
            value: `#${campaign.traffic_source_id}`,
          },
        ]
      : []),
    {
      label: t("Cost"),
      value: `${campaign.cost_value} ${campaign.cost_currency} (${campaign.cost_type})`,
    },
    {
      label: t("Created"),
      value: (
        <time dateTime={campaign.created_at}>
          {new Date(campaign.created_at).toLocaleString(language)}
        </time>
      ),
    },
    {
      label: t("Updated"),
      value: (
        <time dateTime={campaign.updated_at}>
          {new Date(campaign.updated_at).toLocaleString(language)}
        </time>
      ),
    },
  ];

  return (
    <Card role="region" aria-label={title}>
      <CardHeader>
        <CardTitle>{campaign.name}</CardTitle>
        <CardDescription>{title}</CardDescription>
      </CardHeader>
      <CardContent>
        <DetailsList fields={details} />
      </CardContent>
    </Card>
  );
}
