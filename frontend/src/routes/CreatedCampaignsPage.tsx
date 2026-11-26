import { useState } from "react";

import { useCreatedCampaigns, type CreatedCampaignItem } from "@/api/client";
import { QueryBoundary } from "@/components/StateViews";
import { Badge } from "@/components/ui/badge";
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

const PAGE_SIZE = 20;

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
        {item.state !== null && (
          <Badge variant={item.state === "active" ? "default" : "secondary"}>
            {item.state}
          </Badge>
        )}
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
  const [offset, setOffset] = useState(0);
  const query = useCreatedCampaigns(offset, PAGE_SIZE);
  const total = query.data?.total;
  const showPager = query.isError || (total !== undefined && total > 0);

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Created campaigns</h1>
      <QueryBoundary
        query={query}
        isEmpty={(page) => page.total === 0}
        emptyMessage="Adrobot has not created any campaigns yet."
      >
        {(page) => (
          <div
            aria-busy={query.isPlaceholderData}
            className={query.isPlaceholderData ? "opacity-60" : undefined}
          >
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
          </div>
        )}
      </QueryBoundary>
      {showPager && (
        <nav
          aria-label="Pagination"
          className="flex items-center justify-between"
        >
          <p className="text-sm text-muted-foreground">
            {query.data &&
              (query.data.items.length === 0
                ? `No rows at offset ${query.data.offset} of ${query.data.total}`
                : `${query.data.offset + 1}–${query.data.offset + query.data.items.length} of ${query.data.total}`)}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={offset === 0 || query.isFetching}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={
                total === undefined ||
                offset + PAGE_SIZE >= total ||
                query.isFetching
              }
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </Button>
          </div>
        </nav>
      )}
    </section>
  );
}
