import { useEffect, useState } from "react";

import { useLanguage } from "@/i18n/language";

import { useOffers, useSaveStream, type StreamView } from "@/api/client";
import { OfferPicker } from "@/components/OfferPicker";
import {
  EmptyState,
  ErrorMessage,
  QueryBoundary,
} from "@/components/StateViews";
import { useFlaggedIds, type FlagChange } from "@/components/useFlaggedIds";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { draftTotal } from "@/offers/draftOffers";
import { offerDisplay } from "@/offers/offerDisplay";
import { OffersTable } from "@/offers/OffersTable";
import { validateShares } from "@/offers/shares";

import {
  draftView,
  pinProblem,
  sameOffers,
  toSaveRequest,
  type DraftAction,
} from "./draft";
import { RemovedSection } from "./RemovedSection";
import { streamFilters } from "./streamFilters";
import { useStreamDraft } from "./useStreamDraft";

/**
 * One `landings` stream as an editable draft; mount it with `key={stream.id}`.
 *
 * IMPORTANT: `onDirtyChange` must be stable; the page owns the single leave guard for all streams.
 */
export function StreamEditor({
  campaignId,
  stream,
  onDirtyChange,
}: {
  campaignId: number;
  stream: StreamView;
  onDirtyChange: FlagChange;
}) {
  const { t } = useLanguage();
  const { draft, dispatch } = useStreamDraft(stream);
  const offers = useOffers();
  const save = useSaveStream(campaignId, stream.id);
  const { dirty, rows } = draftView(draft);
  const issues = dirty ? validateShares(rows, t) : [];
  const { any: hasRejected, onFlagChange: onRejectedChange } = useFlaggedIds();
  const [tableEpoch, setTableEpoch] = useState(0);
  const issueList = issues.length > 0 && (
    <ul className="list-disc pl-5">
      {issues.map((issue) => (
        <li key={issue.kind}>{issue.message}</li>
      ))}
    </ul>
  );

  useEffect(() => {
    onDirtyChange(stream.id, dirty);
    return () => onDirtyChange(stream.id, false);
  }, [onDirtyChange, stream.id, dirty]);

  const displayOffer = offerDisplay(offers.data, { showIds: true, t });

  function act(action: DraftAction) {
    save.reset();
    dispatch(action);
  }

  function submit() {
    save.mutate(toSaveRequest(draft), {
      onSuccess: (saved) => {
        dispatch({ type: "reset", stream: saved });
        setTableEpoch((epoch) => epoch + 1);
      },
    });
  }

  function discard() {
    act({ type: "discard" });
    setTableEpoch((epoch) => epoch + 1);
  }

  return (
    <Card role="region" aria-label={t("Stream {name}", { name: stream.name })}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{stream.name}</CardTitle>
          <div>
            {dirty && <Badge variant="warning">{t("Unsaved changes")}</Badge>}
            <div role="status">
              {!dirty && save.data && sameOffers(save.data, stream) && (
                <Badge variant="success">{t("Saved")}</Badge>
              )}
            </div>
          </div>
        </div>
        <CardDescription>
          {t("Stream {name}", { name: stream.id })}
        </CardDescription>
        <CardDescription className="wrap-break-word">
          {streamFilters(stream, t)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset
          disabled={save.isPending}
          className="m-0 min-w-0 space-y-4 border-0 p-0"
        >
          {rows.length === 0 ? (
            <EmptyState message={t("This stream has no offers.")} />
          ) : (
            <OffersTable
              key={tableEpoch}
              rows={rows}
              label={t("Offers of {name}", { name: stream.name })}
              displayOffer={displayOffer}
              onPin={({ offerId }, pinned) =>
                act({ type: pinned ? "pin" : "unpin", offerId })
              }
              onShareChange={(offerId, share) =>
                act({ type: "setPin", offerId, share })
              }
              onRemove={(offerId) => act({ type: "remove", offerId })}
              onRejectedChange={onRejectedChange}
              pinProblem={(offerId, share) =>
                pinProblem(draft, offerId, share, t)
              }
            />
          )}
          <p className="text-sm font-medium">
            {t("Total: {total}%", { total: draftTotal(rows) })}
          </p>
          {(issues.length > 0 || hasRejected) && (
            <Alert variant="destructive">
              <AlertDescription>
                {issueList}
                <p>{t("Save is disabled until this is fixed.")}</p>
              </AlertDescription>
            </Alert>
          )}
          <QueryBoundary query={offers}>
            {(all) => (
              <OfferPicker
                offers={all}
                selectedIds={draft.offers.map((offer) => offer.offerId)}
                onSelect={(offerId) => act({ type: "add", offerId })}
              />
            )}
          </QueryBoundary>
          <RemovedSection
            draft={draft}
            offers={offers.data}
            displayOffer={displayOffer}
            dispatch={act}
          />
          {save.error && <ErrorMessage error={save.error} />}
          <div className="flex gap-2">
            <Button
              disabled={
                !dirty || issues.length > 0 || hasRejected || save.isPending
              }
              onClick={submit}
            >
              {save.isPending ? t("Saving…") : t("Save")}
            </Button>
            <Button
              variant="outline"
              disabled={!dirty || save.isPending}
              onClick={discard}
            >
              {t("Discard")}
            </Button>
          </div>
        </fieldset>
      </CardContent>
    </Card>
  );
}
