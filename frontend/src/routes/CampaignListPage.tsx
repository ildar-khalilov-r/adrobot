import { useCampaigns, type CampaignSummary } from "@/api/client";
import { Pager, StalePage } from "@/components/Pager";
import { StateBadge } from "@/components/StateBadge";
import { QueryBoundary } from "@/components/StateViews";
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

function CampaignRow({ campaign }: { campaign: CampaignSummary }) {
  return (
    <TableRow>
      <TableCell>{campaign.name}</TableCell>
      <TableCell>
        <StateBadge state={campaign.state} />
      </TableCell>
      <TableCell>
        <TextLink to={`/editor?campaign=${campaign.id}`}>
          Open in the editor
        </TextLink>
      </TableCell>
    </TableRow>
  );
}

export function CampaignListPage() {
  const paging = usePagedOffset();
  const { offset } = paging;
  const query = useCampaigns(offset, PAGE_SIZE);
  const showPager = offset > 0 || !!query.data?.items.length;

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Campaigns</h1>
      <QueryBoundary
        query={query}
        isEmpty={(page) => page.items.length === 0}
        emptyMessage={
          offset > 0
            ? "No campaigns on this page."
            : "Keitaro has no campaigns yet."
        }
      >
        {(page) => (
          <StalePage stale={query.isPlaceholderData}>
            <Table aria-label="Campaigns">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Editor</TableHead>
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
    </section>
  );
}
