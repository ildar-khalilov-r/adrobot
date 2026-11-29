import { useSearchParams } from "react-router-dom";

import { useLanguage } from "@/i18n/language";

import {
  useCampaigns,
  useCreatedCampaigns,
  type CampaignSummary,
  type CreatedCampaignItem,
} from "@/api/client";
import { Pager, StalePage } from "@/components/Pager";
import { StateBadge } from "@/components/StateBadge";
import { QueryBoundary } from "@/components/StateViews";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TextLink } from "@/components/ui/text-link";
import { PAGE_SIZE, usePagedOffset } from "@/components/usePagedOffset";
import { CREATED_FILTER, editorPath, FILTER_PARAM } from "@/routes/paths";

function EditLink({ id, name }: { id: number; name: string }) {
  const { t } = useLanguage();
  return (
    <TextLink to={editorPath(id)} aria-label={t("Edit {name}", { name })}>
      {t("Edit")}
    </TextLink>
  );
}

function CampaignRow({ campaign }: { campaign: CampaignSummary }) {
  return (
    <TableRow>
      <TableCell>{campaign.name}</TableCell>
      <TableCell>
        <StateBadge state={campaign.state} />
      </TableCell>
      <TableCell>
        <EditLink id={campaign.id} name={campaign.name} />
      </TableCell>
    </TableRow>
  );
}

function CreatedRow({ item }: { item: CreatedCampaignItem }) {
  const { language, t } = useLanguage();
  return (
    <TableRow>
      <TableCell>
        {item.deleted ? (
          <span className="text-muted-foreground italic">
            {t("deleted in Keitaro")}
          </span>
        ) : (
          item.name
        )}
      </TableCell>
      <TableCell>
        {item.state !== null && <StateBadge state={item.state} />}
      </TableCell>
      <TableCell>
        {new Date(item.created_at).toLocaleString(language)}
      </TableCell>
      <TableCell>
        {!item.deleted && (
          <EditLink
            id={item.keitaro_campaign_id}
            name={item.name ?? String(item.keitaro_campaign_id)}
          />
        )}
      </TableCell>
    </TableRow>
  );
}

function AllCampaigns() {
  const { t } = useLanguage();
  const paging = usePagedOffset();
  const { offset } = paging;
  const query = useCampaigns(offset, PAGE_SIZE);
  const showPager = offset > 0 || !!query.data?.items.length;

  return (
    <>
      <QueryBoundary
        query={query}
        isEmpty={(page) => page.items.length === 0}
        emptyMessage={
          offset > 0
            ? t("No campaigns on this page.")
            : t("Keitaro has no campaigns yet.")
        }
      >
        {(page) => (
          <StalePage stale={query.isPlaceholderData}>
            <Table aria-label={t("Campaigns")}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Name")}</TableHead>
                  <TableHead>{t("State")}</TableHead>
                  <TableHead>{t("Editor")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.items.map((campaign) => (
                  <CampaignRow key={campaign.id} campaign={campaign} />
                ))}
              </TableBody>
            </Table>
          </StalePage>
        )}
      </QueryBoundary>
      {showPager && (
        <Pager
          {...paging}
          noun="campaigns"
          shown={
            query.data && {
              offset: query.data.offset,
              count: query.data.items.length,
            }
          }
          isFetching={query.isFetching}
          // NOTE: Keitaro reports no total, so a full page may be the last one and Next then shows an empty page.
          canNext={query.data?.items.length === PAGE_SIZE}
        />
      )}
    </>
  );
}

function CreatedCampaigns() {
  const { t } = useLanguage();
  const paging = usePagedOffset();
  const { offset } = paging;
  const query = useCreatedCampaigns(offset, PAGE_SIZE);
  const total = query.data?.total;
  const showPager = offset > 0 || !!query.data?.items.length;

  return (
    <>
      <QueryBoundary
        query={query}
        isEmpty={(page) => page.items.length === 0}
        emptyMessage={
          offset > 0
            ? t("No campaigns on this page.")
            : t("No campaigns created here yet.")
        }
      >
        {(page) => (
          <StalePage stale={query.isPlaceholderData}>
            <Table aria-label={t("Created campaigns")}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Name")}</TableHead>
                  <TableHead>{t("State")}</TableHead>
                  <TableHead>{t("Created")}</TableHead>
                  <TableHead>{t("Editor")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.items.map((item) => (
                  <CreatedRow key={item.keitaro_campaign_id} item={item} />
                ))}
              </TableBody>
            </Table>
          </StalePage>
        )}
      </QueryBoundary>
      {showPager && (
        <Pager
          {...paging}
          noun="rows"
          shown={
            query.data && {
              offset: query.data.offset,
              count: query.data.items.length,
              total: query.data.total,
            }
          }
          isFetching={query.isFetching}
          canNext={total !== undefined && offset + PAGE_SIZE < total}
        />
      )}
    </>
  );
}

const FILTERS = [
  { value: "all", label: "All" },
  { value: CREATED_FILTER, label: "Created here" },
] as const;

export function CampaignListPage() {
  const { t } = useLanguage();
  const [params, setParams] = useSearchParams();
  const filter =
    params.get(FILTER_PARAM) === CREATED_FILTER ? CREATED_FILTER : "all";

  function select(value: string) {
    setParams(value === CREATED_FILTER ? { [FILTER_PARAM]: value } : {});
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{t("Campaigns")}</h1>
      <div role="group" aria-label={t("Filter")} className="flex gap-2">
        {FILTERS.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? "default" : "outline"}
            aria-pressed={filter === value}
            onClick={() => select(value)}
          >
            {t(label)}
          </Button>
        ))}
      </div>
      {/* NOTE: each filter is its own component, so switching remounts it and paging restarts at the first page. */}
      {filter === CREATED_FILTER ? <CreatedCampaigns /> : <AllCampaigns />}
    </section>
  );
}
