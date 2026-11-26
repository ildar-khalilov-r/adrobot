import { useCreatedCampaigns, type CreatedCampaignItem } from "@/api/client";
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

function CampaignRow({ item }: { item: CreatedCampaignItem }) {
  return (
    <TableRow>
      <TableCell>
        {item.deleted ? (
          <span className="text-muted-foreground italic">
            deleted in Keitaro
          </span>
        ) : (
          item.name
        )}
      </TableCell>
      <TableCell>
        {item.state !== null && <StateBadge state={item.state} />}
      </TableCell>
      <TableCell>{new Date(item.created_at).toLocaleString()}</TableCell>
      <TableCell>
        {!item.deleted && (
          <TextLink to={`/editor?campaign=${item.keitaro_campaign_id}`}>
            Open in the editor
          </TextLink>
        )}
      </TableCell>
    </TableRow>
  );
}

export function CreatedCampaignsPage() {
  const paging = usePagedOffset();
  const { offset } = paging;
  const query = useCreatedCampaigns(offset, PAGE_SIZE);
  const total = query.data?.total;
  const showPager = offset > 0 || !!query.data?.items.length;

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Created campaigns</h1>
      <QueryBoundary
        query={query}
        isEmpty={(page) => page.items.length === 0}
        emptyMessage={
          offset > 0
            ? "No campaigns on this page."
            : "Adrobot has not created any campaigns yet."
        }
      >
        {(page) => (
          <StalePage stale={query.isPlaceholderData}>
            <Table aria-label="Created campaigns">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Editor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.items.map((item) => (
                  <CampaignRow key={item.keitaro_campaign_id} item={item} />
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
    </section>
  );
}
