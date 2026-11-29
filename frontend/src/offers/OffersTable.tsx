import { useEffect, useId, useRef, useState, type FocusEvent } from "react";

import { useLanguage } from "@/i18n/language";

import type { FlagChange } from "@/components/useFlaggedIds";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import type { DraftRow } from "./draftOffers";
import type { OfferDisplay } from "./offerDisplay";
import { pinRangeMessage } from "./shares";

interface OfferControls {
  displayOffer: OfferDisplay;
  onPin: (row: DraftRow, pinned: boolean) => void;
  onShareChange: (offerId: number, share: number) => void;
  onRemove: (offerId: number) => void;
  onRejectedChange: FlagChange;
  pinProblem?: (offerId: number, share: number) => string | null;
}

/**
 * A share field that is either synced with the draft or rejected: the typed text stays with its
 * error until a valid value or a blur, and the owner is told through `onRejectedChange`.
 *
 * IMPORTANT: `onRejectedChange` must be stable (see `useFlaggedIds`); the entry is cleared on unmount.
 */
function ShareInput({
  offerId,
  share,
  name,
  onChange,
  onRejectedChange,
  pinProblem,
}: {
  offerId: number;
  share: number;
  name: string;
  onChange: (share: number) => void;
  onRejectedChange: FlagChange;
  pinProblem?: (share: number) => string | null;
}) {
  const { t } = useLanguage();
  const [typed, setTyped] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [seenShare, setSeenShare] = useState(share);
  if (share !== seenShare) {
    setSeenShare(share);
    if (!focused) {
      setTyped(null);
    }
  }
  const problemOf = (text: string) =>
    text.trim() === ""
      ? pinRangeMessage(t)
      : (pinProblem?.(Number(text)) ?? null);
  const problem = typed === null ? null : problemOf(typed);
  const rejected = problem !== null;
  const hintId = useId();
  const focusShare = useRef<number | null>(null);

  useEffect(() => {
    onRejectedChange(offerId, rejected);
    return () => onRejectedChange(offerId, false);
  }, [onRejectedChange, offerId, rejected]);

  function change(value: string) {
    setTyped(value);
    if (value.trim() !== "" && problemOf(value) === null) {
      onChange(Number(value));
    }
  }

  function restore() {
    if (rejected && focusShare.current !== null) {
      onChange(focusShare.current);
    }
    setTyped(null);
  }

  /**
   * NOTE: a blur with no `relatedTarget` is a click on a disabled button or on blank page; the
   * rejected text stays so that click cannot submit the value it just reverted.
   */
  function blur(event: FocusEvent<HTMLInputElement>) {
    setFocused(false);
    if (!rejected || event.relatedTarget !== null) {
      restore();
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
        aria-label={t("Share of {name}", { name })}
        aria-invalid={Boolean(problem)}
        aria-describedby={problem ? hintId : undefined}
        value={typed ?? String(share)}
        onChange={(event) => change(event.target.value)}
        onFocus={() => {
          focusShare.current = share;
          setFocused(true);
        }}
        onBlur={blur}
        onKeyDown={(event) => {
          if (event.key === "Escape") restore();
        }}
      />
      {problem && (
        <p id={hintId} className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

function OfferRow({
  row,
  controls,
}: {
  row: DraftRow;
  controls: OfferControls;
}) {
  const { t } = useLanguage();
  const { offerId, share, pinned } = row;
  const { name, label } = controls.displayOffer(offerId);
  const pinBlocked = pinned ? null : controls.pinProblem?.(offerId, share);
  const hintId = useId();

  return (
    <TableRow>
      <TableCell>{label}</TableCell>
      <TableCell>
        {pinned ? (
          <ShareInput
            offerId={offerId}
            share={share}
            name={name}
            onChange={(value) => controls.onShareChange(offerId, value)}
            onRejectedChange={controls.onRejectedChange}
            pinProblem={(value) =>
              controls.pinProblem?.(offerId, value) ?? null
            }
          />
        ) : (
          <span aria-label={t("Share of {name}", { name })}>{share}%</span>
        )}
      </TableCell>
      <TableCell>
        <Label className="flex items-center gap-2 font-normal">
          <input
            type="checkbox"
            checked={pinned}
            disabled={Boolean(pinBlocked)}
            aria-label={t("Pin {name}", { name })}
            aria-describedby={pinBlocked ? hintId : undefined}
            onChange={(event) => controls.onPin(row, event.target.checked)}
          />
          {t("Pinned")}
        </Label>
        {pinBlocked && (
          <p id={hintId} className="text-sm text-muted-foreground">
            {pinBlocked}
          </p>
        )}
      </TableCell>
      <TableCell>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => controls.onRemove(offerId)}
          aria-label={t("Remove {name}", { name })}
        >
          {t("Remove")}
        </Button>
      </TableCell>
    </TableRow>
  );
}

export function OffersTable({
  rows,
  label,
  ...controls
}: OfferControls & { rows: DraftRow[]; label: string }) {
  const { t } = useLanguage();
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("Offer")}</TableHead>
          <TableHead>{t("Share (%)")}</TableHead>
          <TableHead>{t("Pin")}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <OfferRow key={row.offerId} row={row} controls={controls} />
        ))}
      </TableBody>
    </Table>
  );
}
