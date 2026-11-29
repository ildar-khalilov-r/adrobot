import { useId, useState } from "react";

import { useLanguage } from "@/i18n/language";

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

interface OfferControls {
  displayOffer: OfferDisplay;
  onPin: (row: DraftRow, pinned: boolean) => void;
  onShareChange: (offerId: number, share: number) => void;
  onRemove: (offerId: number) => void;
  pinProblem?: (offerId: number, share: number) => string | null;
}

function ShareInput({
  share,
  name,
  onChange,
  pinProblem,
}: {
  share: number;
  name: string;
  onChange: (share: number) => void;
  pinProblem?: (share: number) => string | null;
}) {
  const { t } = useLanguage();
  const [typed, setTyped] = useState<string | null>(null);
  const problem =
    typed === null || typed.trim() === "" ? null : pinProblem?.(Number(typed));
  const hintId = useId();

  function change(value: string) {
    setTyped(value);
    if (value.trim() !== "") {
      onChange(Number(value));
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
        onBlur={() => setTyped(null)}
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
            share={share}
            name={name}
            onChange={(value) => controls.onShareChange(offerId, value)}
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
