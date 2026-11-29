import { useCallback, useState } from "react";
import { useParams } from "react-router-dom";

import { useLanguage } from "@/i18n/language";

import { useCampaign } from "@/api/client";
import { CampaignDetails } from "@/editor/CampaignDetails";
import { StreamCard } from "@/editor/StreamCard";
import { StreamEditor } from "@/editor/StreamEditor";
import { useLeaveGuard } from "@/editor/useLeaveGuard";
import { EmptyState, QueryBoundary } from "@/components/StateViews";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TextLink } from "@/components/ui/text-link";

/** The id from the route's `:id`, or null when it is not a positive integer. */
export function parseCampaignId(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function CampaignEditor({ campaignId }: { campaignId: number }) {
  const { t } = useLanguage();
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
    <QueryBoundary query={query}>
      {(detail) => (
        <div className="space-y-4">
          <CampaignDetails campaign={detail.campaign} />
          {detail.streams.length === 0 ? (
            <EmptyState message={t("This campaign has no streams.")} />
          ) : (
            detail.streams.map((stream) =>
              stream.schema === "landings" ? (
                <StreamEditor
                  key={stream.id}
                  campaignId={campaignId}
                  stream={stream}
                  onDirtyChange={onDirtyChange}
                />
              ) : (
                <StreamCard key={stream.id} stream={stream} />
              ),
            )
          )}
        </div>
      )}
    </QueryBoundary>
  );
}

export function EditorPage() {
  const { t } = useLanguage();
  const { id: raw = "" } = useParams();
  const campaignId = parseCampaignId(raw);

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{t("Editor")}</h1>
      {campaignId === null ? (
        <Alert>
          <AlertDescription>
            {t("“{id}” is not a valid campaign id.", { id: raw })}{" "}
            <TextLink to="/campaigns">
              {t("Choose one from the campaigns list")}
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
