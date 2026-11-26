import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useCampaign } from "@/api/client";
import { StreamEditor } from "@/editor/StreamEditor";
import { useLeaveGuard } from "@/editor/useLeaveGuard";
import { QueryBoundary } from "@/components/StateViews";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TextLink } from "@/components/ui/text-link";

/** The id in `?campaign=`, or null when it is missing or not a positive integer. */
export function parseCampaignId(value: string | null): number | null {
  if (value === null || !/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function CampaignEditor({ campaignId }: { campaignId: number }) {
  const query = useCampaign(campaignId);
  const [dirtyStreams, setDirtyStreams] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const onDirtyChange = useCallback((streamId: number, dirty: boolean) => {
    setDirtyStreams((current) => {
      if (current.has(streamId) === dirty) {
        return current;
      }
      const next = new Set(current);
      if (dirty) {
        next.add(streamId);
      } else {
        next.delete(streamId);
      }
      return next;
    });
  }, []);
  useLeaveGuard(dirtyStreams.size > 0);
  return (
    <QueryBoundary
      query={query}
      isEmpty={(detail) => detail.streams.length === 0}
      emptyMessage="This campaign has no landings streams to edit."
    >
      {(detail) => (
        <div className="space-y-4">
          <h2 className="text-lg font-medium">{detail.campaign.name}</h2>
          {detail.streams.map((stream) => (
            <StreamEditor
              key={stream.id}
              campaignId={campaignId}
              stream={stream}
              onDirtyChange={onDirtyChange}
            />
          ))}
        </div>
      )}
    </QueryBoundary>
  );
}

export function EditorPage() {
  const [params] = useSearchParams();
  const raw = params.get("campaign");
  const campaignId = parseCampaignId(raw);

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Editor</h1>
      {campaignId === null ? (
        <Alert>
          <AlertDescription>
            {raw === null
              ? "No campaign selected. "
              : `“${raw}” is not a valid campaign id. `}
            <TextLink to="/campaigns">
              Choose one from the campaigns list
            </TextLink>
            .
          </AlertDescription>
        </Alert>
      ) : (
        <CampaignEditor key={campaignId} campaignId={campaignId} />
      )}
    </section>
  );
}
