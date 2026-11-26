import type { UseQueryResult } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import {
  ApiError,
  useCreateCampaign,
  useDomains,
  useGroups,
  useOffers,
  useTrafficSources,
  type CreateCampaignRequest,
  type OfferOption,
  type Option,
} from "@/api/client";
import { QueryBoundary } from "@/components/StateViews";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { TextLink } from "@/components/ui/text-link";

const GEO_PATTERN = /^[A-Z]{2}$/;

type FieldName = keyof CreateCampaignRequest;

interface FormState {
  name: string;
  geo: string;
  offer_id: string;
  domain_id: string;
  group_id: string;
  traffic_source_id: string;
}

const EMPTY_FORM: FormState = {
  name: "",
  geo: "",
  offer_id: "",
  domain_id: "",
  group_id: "",
  traffic_source_id: "",
};

const SELECT_FIELDS: FieldName[] = [
  "offer_id",
  "domain_id",
  "group_id",
  "traffic_source_id",
];

/** Mirrors the schema checks of `CreateCampaignRequest`; the server stays authoritative. */
function validate(form: FormState): Partial<Record<FieldName, string>> {
  const errors: Partial<Record<FieldName, string>> = {};
  if (form.name.trim() === "") {
    errors.name = "Enter a name";
  }
  if (!GEO_PATTERN.test(form.geo)) {
    errors.geo = "Enter a two-letter country code, e.g. US";
  }
  for (const field of SELECT_FIELDS) {
    if (form[field] === "") {
      errors[field] = "Choose one";
    }
  }
  return errors;
}

function offerLabel(offer: OfferOption): string {
  const countries =
    offer.country.length > 0 ? ` (${offer.country.join(", ")})` : "";
  return `${offer.name}${countries} · ${offer.state}`;
}

function toRequest(form: FormState): CreateCampaignRequest {
  return {
    name: form.name.trim(),
    geo: form.geo,
    offer_id: Number(form.offer_id),
    domain_id: Number(form.domain_id),
    group_id: Number(form.group_id),
    traffic_source_id: Number(form.traffic_source_id),
  };
}

function serverFieldErrors(error: unknown): Partial<Record<FieldName, string>> {
  const errors: Partial<Record<FieldName, string>> = {};
  if (error instanceof ApiError && error.status === 422) {
    for (const { loc, message } of error.fields) {
      const field = loc[1];
      if (loc[0] === "body" && typeof field === "string") {
        errors[field as FieldName] = message; // IMPORTANT: loc[1] is a request field name; an unknown one is stored but never rendered.
      }
    }
  }
  return errors;
}

function FieldError({ message }: { message: string | undefined }) {
  return message ? <p className="text-sm text-destructive">{message}</p> : null;
}

interface LookupSelectProps<T extends Option> {
  label: string;
  field: FieldName;
  value: string;
  error: string | undefined;
  query: UseQueryResult<T[], Error>;
  onChange: (field: FieldName, value: string) => void;
  optionLabel?: (option: T) => string;
  optionDisabled?: (option: T) => boolean;
}

function LookupSelect<T extends Option>({
  label,
  field,
  value,
  error,
  query,
  onChange,
  optionLabel = (option) => option.name,
  optionDisabled = () => false,
}: LookupSelectProps<T>) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={field}>{label}</Label>
      <QueryBoundary
        query={query}
        isEmpty={(options) => options.length === 0}
        emptyMessage={`No ${label.toLowerCase()} options in Keitaro`}
      >
        {(options) => (
          <NativeSelect
            id={field}
            value={value}
            onChange={(event) => onChange(field, event.target.value)}
          >
            <option value="">Select…</option>
            {options.map((option) => (
              <option
                key={option.id}
                value={option.id}
                disabled={optionDisabled(option)}
              >
                {optionLabel(option)}
              </option>
            ))}
          </NativeSelect>
        )}
      </QueryBoundary>
      <FieldError message={error} />
    </div>
  );
}

export function CreatorPage() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [clientErrors, setClientErrors] = useState<
    Partial<Record<FieldName, string>>
  >({});
  const offers = useOffers();
  const domains = useDomains();
  const groups = useGroups();
  const trafficSources = useTrafficSources();
  const create = useCreateCampaign();

  const fieldErrors = { ...serverFieldErrors(create.error), ...clientErrors };
  const failure = create.error ?? undefined;

  function setField(field: FieldName, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setClientErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([name]) => name !== field),
      ),
    );
    if (create.isError || create.isSuccess) {
      create.reset();
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const errors = validate(form);
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    create.mutate(toRequest(form), { onSuccess: () => setForm(EMPTY_FORM) });
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Creator</h1>
      {create.isSuccess && (
        <Alert variant="success" role="status">
          <AlertDescription>
            Created campaign “{create.data.name}”.{" "}
            <TextLink to={`/editor?campaign=${create.data.campaign_id}`}>
              Open in the editor
            </TextLink>
            {" · "}
            <TextLink to="/created">View created campaigns</TextLink>
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>New campaign</CardTitle>
          <CardDescription>
            Creates the campaign in Keitaro with its stream and offer.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(event) => setField("name", event.target.value)}
              />
              <FieldError message={fieldErrors.name} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="geo">Geo code</Label>
              <Input
                id="geo"
                value={form.geo}
                maxLength={2}
                onChange={(event) =>
                  setField("geo", event.target.value.toUpperCase())
                }
              />
              <FieldError message={fieldErrors.geo} />
            </div>
            <LookupSelect
              label="Offer"
              field="offer_id"
              value={form.offer_id}
              error={fieldErrors.offer_id}
              query={offers}
              onChange={setField}
              optionLabel={offerLabel}
              optionDisabled={(offer) => offer.state !== "active"}
            />
            <LookupSelect
              label="Domain"
              field="domain_id"
              value={form.domain_id}
              error={fieldErrors.domain_id}
              query={domains}
              onChange={setField}
            />
            <LookupSelect
              label="Group"
              field="group_id"
              value={form.group_id}
              error={fieldErrors.group_id}
              query={groups}
              onChange={setField}
            />
            <LookupSelect
              label="Traffic source"
              field="traffic_source_id"
              value={form.traffic_source_id}
              error={fieldErrors.traffic_source_id}
              query={trafficSources}
              onChange={setField}
            />
            {failure && (
              <Alert variant="destructive">
                <AlertDescription>
                  {failure instanceof ApiError && failure.step ? (
                    <strong>Step “{failure.step}”: </strong>
                  ) : null}
                  {failure.message}
                </AlertDescription>
              </Alert>
            )}
            <Button
              type="submit"
              className="justify-self-start"
              disabled={create.isPending}
            >
              {create.isPending ? "Creating…" : "Create campaign"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
