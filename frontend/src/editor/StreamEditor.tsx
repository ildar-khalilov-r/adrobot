import { useEffect, useId, useState } from "react";

import {
  useOffers,
  useSaveStream,
  type OfferOption,
  type StreamView,
} from "@/api/client";
import {
  EmptyState,
  ErrorMessage,
  QueryBoundary,
} from "@/components/StateViews";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { validateShares } from "./shares";
import {
  draftRows,
  draftTotal,
  isDirty,
  pinProblem,
  toSaveRequest,
  type Draft,
  type DraftAction,
  type DraftRow,
} from "./draft";
import { useStreamDraft } from "./useStreamDraft";

type Dispatch = (action: DraftAction) => void;
type NameOf = (offerId: number) => string;

function ShareInput({
  draft,
  row,
  name,
  dispatch,
}: {
  draft: Draft;
  row: DraftRow;
  name: string;
  dispatch: Dispatch;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const problem =
    typed === null || typed.trim() === ""
      ? null
      : pinProblem(draft, row.offerId, Number(typed));

  function change(value: string) {
    setTyped(value);
    if (value.trim() !== "") {
      dispatch({ type: "setPin", offerId: row.offerId, share: Number(value) });
    }
  }

  return (
    <div className="grid gap-1">
      <Input
        type="number"
        inputMode="numeric"
        min={0}
        max={100}
        className="w-24"
        aria-label={`Share of ${name}`}
        aria-invalid={problem !== null}
        value={typed ?? String(row.share)}
        onChange={(event) => change(event.target.value)}
        onBlur={() => setTyped(null)}
      />
      {problem && <p className="text-sm text-destructive">{problem}</p>}
    </div>
  );
}

function OfferRow({
  draft,
  row,
  nameOf,
  dispatch,
}: {
  draft: Draft;
  row: DraftRow;
  nameOf: NameOf;
  dispatch: Dispatch;
}) {
  const name = nameOf(row.offerId);
  const pinBlocked = row.pinned
    ? null
    : pinProblem(draft, row.offerId, row.share);
  const hintId = useId();
  return (
    <TableRow>
      <TableCell>{name}</TableCell>
      <TableCell>
        {row.pinned ? (
          <ShareInput draft={draft} row={row} name={name} dispatch={dispatch} />
        ) : (
          <span aria-label={`Share of ${name}`}>{row.share}%</span>
        )}
      </TableCell>
      <TableCell>
        <Label className="flex items-center gap-2 font-normal">
          <input
            type="checkbox"
            checked={row.pinned}
            disabled={pinBlocked !== null}
            aria-label={`Pin ${name}`}
            aria-describedby={pinBlocked === null ? undefined : hintId}
            onChange={(event) =>
              dispatch({
                type: event.target.checked ? "pin" : "unpin",
                offerId: row.offerId,
              })
            }
          />
          Pinned
        </Label>
        {pinBlocked !== null && (
          <p id={hintId} className="text-sm text-muted-foreground">
            {pinBlocked}
          </p>
        )}
      </TableCell>
      <TableCell>
        <Button
          variant="outline"
          size="sm"
          onClick={() => dispatch({ type: "remove", offerId: row.offerId })}
          aria-label={`Remove ${name}`}
        >
          Remove
        </Button>
      </TableCell>
    </TableRow>
  );
}

function AddOffer({
  draft,
  offers,
  dispatch,
}: {
  draft: Draft;
  offers: OfferOption[];
  dispatch: Dispatch;
}) {
  const inStream = new Set(draft.offers.map((offer) => offer.offerId));
  const available = offers.filter((offer) => !inStream.has(offer.id));
  return (
    <NativeSelect
      aria-label="Add an offer"
      value=""
      disabled={available.length === 0}
      onChange={(event) =>
        dispatch({ type: "add", offerId: Number(event.target.value) })
      }
    >
      <option value="">
        {available.length === 0 ? "No offers left to add" : "Add an offer…"}
      </option>
      {available.map((offer) => (
        <option key={offer.id} value={offer.id}>
          {offer.name} · {offer.state}
        </option>
      ))}
    </NativeSelect>
  );
}

function RemovedSection({
  draft,
  nameOf,
  dispatch,
}: {
  draft: Draft;
  nameOf: NameOf;
  dispatch: Dispatch;
}) {
  return (
    <section className="space-y-2" aria-label="Removed offers">
      <h3 className="text-sm font-medium">Removed</h3>
      {draft.removed.length === 0 ? (
        <EmptyState message="No removed offers." />
      ) : (
        <ul className="space-y-2">
          {draft.removed.map((entry) => {
            const name = nameOf(entry.offerId);
            return (
              <li
                key={entry.offerId}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span>
                  {name}{" "}
                  <span className="text-muted-foreground">
                    {entry.removedAt === null
                      ? "(removed in this draft)"
                      : `(removed ${new Date(entry.removedAt).toLocaleString()})`}
                  </span>
                </span>
                <span className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Bring back ${name}`}
                    onClick={() =>
                      dispatch({ type: "bringBack", offerId: entry.offerId })
                    }
                  >
                    Bring back
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Remove ${name} completely`}
                    onClick={() =>
                      dispatch({
                        type: "removeCompletely",
                        offerId: entry.offerId,
                      })
                    }
                  >
                    Remove completely
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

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
  onDirtyChange: (streamId: number, dirty: boolean) => void;
}) {
  const { draft, dispatch } = useStreamDraft(stream);
  const offers = useOffers();
  const save = useSaveStream(campaignId, stream.id);
  const rows = draftRows(draft);
  const dirty = isDirty(draft, rows);
  const issues = validateShares(rows);

  useEffect(() => {
    onDirtyChange(stream.id, dirty);
    return () => onDirtyChange(stream.id, false);
  }, [onDirtyChange, stream.id, dirty]);

  const names = new Map(offers.data?.map((offer) => [offer.id, offer.name]));
  const nameOf: NameOf = (offerId) => names.get(offerId) ?? `Offer #${offerId}`;

  function act(action: DraftAction) {
    if (save.isError) {
      save.reset();
    }
    dispatch(action);
  }

  function submit() {
    save.mutate(toSaveRequest(draft), {
      onSuccess: (saved) => dispatch({ type: "reset", stream: saved }),
    });
  }

  return (
    <Card aria-label={`Stream ${stream.name}`}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>{stream.name}</CardTitle>
          {dirty && <Badge>Unsaved changes</Badge>}
        </div>
        <CardDescription>Stream {stream.id}</CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset
          disabled={save.isPending}
          className="m-0 min-w-0 space-y-4 border-0 p-0"
        >
          {rows.length === 0 ? (
            <EmptyState message="This stream has no offers." />
          ) : (
            <Table aria-label={`Offers of ${stream.name}`}>
              <TableHeader>
                <TableRow>
                  <TableHead>Offer</TableHead>
                  <TableHead>Share (%)</TableHead>
                  <TableHead>Pin</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <OfferRow
                    key={row.offerId}
                    draft={draft}
                    row={row}
                    nameOf={nameOf}
                    dispatch={act}
                  />
                ))}
              </TableBody>
            </Table>
          )}
          <p className="text-sm font-medium">Total: {draftTotal(rows)}%</p>
          {issues.length > 0 && (
            <Alert variant="destructive">
              <AlertDescription>
                <ul className="list-disc pl-5">
                  {issues.map((issue) => (
                    <li key={issue.kind}>{issue.message}</li>
                  ))}
                </ul>
                <p>Save is disabled until this is fixed.</p>
              </AlertDescription>
            </Alert>
          )}
          <QueryBoundary query={offers}>
            {(all) => <AddOffer draft={draft} offers={all} dispatch={act} />}
          </QueryBoundary>
          <RemovedSection draft={draft} nameOf={nameOf} dispatch={act} />
          {save.error && <ErrorMessage error={save.error} />}
          <div className="flex gap-2">
            <Button
              disabled={!dirty || issues.length > 0 || save.isPending}
              onClick={submit}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
            <Button
              variant="outline"
              disabled={!dirty || save.isPending}
              onClick={() => act({ type: "discard" })}
            >
              Discard
            </Button>
          </div>
        </fieldset>
      </CardContent>
    </Card>
  );
}
