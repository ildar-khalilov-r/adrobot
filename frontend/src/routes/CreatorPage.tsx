import { useState, type FormEvent } from "react";

import {
  ApiError,
  useCreateCampaign,
  type CreateCampaignRequest,
  type Option,
} from "@/api/client";
import { useCreatorLookups } from "@/api/lookups";
import { LookupCombobox } from "@/components/LookupCombobox";
import { offerLabel } from "@/components/offerLabel";
import { ErrorMessage, Loading } from "@/components/StateViews";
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
import { TextLink } from "@/components/ui/text-link";
import { createdCampaignsPath, editorPath } from "@/routes/paths";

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

interface LookupFieldProps<T extends Option> {
  label: string;
  field: FieldName;
  value: string;
  error: string | undefined;
  options: T[] | undefined;
  onChange: (field: FieldName, value: string) => void;
  optionLabel?: (option: T) => string;
  optionDisabled?: (option: T) => boolean;
}

function LookupField<T extends Option>({
  label,
  field,
  value,
  error,
  options,
  onChange,
  optionLabel,
  optionDisabled,
}: LookupFieldProps<T>) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={field}>{label}</Label>
      <LookupCombobox
        id={field}
        options={options}
        value={Number(value) || null}
        onSelect={(id) => onChange(field, String(id))}
        optionLabel={optionLabel}
        optionDisabled={optionDisabled}
        emptyMessage={`No ${label.toLowerCase()} options in Keitaro`}
      />
      <FieldError message={error} />
    </div>
  );
}

export function CreatorPage() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [clientErrors, setClientErrors] = useState<
    Partial<Record<FieldName, string>>
  >({});
  const create = useCreateCampaign();
  const lookups = useCreatorLookups();
  const ready = lookups.status === "ready" ? lookups : undefined;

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
            <TextLink to={editorPath(create.data.campaign_id)}>Edit</TextLink>
            {" · "}
            <TextLink to={createdCampaignsPath()}>
              View created campaigns
            </TextLink>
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
            <LookupField
              label="Offer"
              field="offer_id"
              value={form.offer_id}
              error={fieldErrors.offer_id}
              options={ready?.offers}
              onChange={setField}
              optionLabel={offerLabel}
              optionDisabled={(offer) => offer.state !== "active"}
            />
            <LookupField
              label="Domain"
              field="domain_id"
              value={form.domain_id}
              error={fieldErrors.domain_id}
              options={ready?.domains}
              onChange={setField}
            />
            <LookupField
              label="Group"
              field="group_id"
              value={form.group_id}
              error={fieldErrors.group_id}
              options={ready?.groups}
              onChange={setField}
            />
            <LookupField
              label="Traffic source"
              field="traffic_source_id"
              value={form.traffic_source_id}
              error={fieldErrors.traffic_source_id}
              options={ready?.trafficSources}
              onChange={setField}
            />
            {lookups.status === "pending" && <Loading />}
            {lookups.status === "failed" && (
              <ErrorMessage error={lookups.error} onRetry={lookups.retry} />
            )}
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
              disabled={create.isPending || lookups.status !== "ready"}
            >
              {create.isPending ? "Creating…" : "Create campaign"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
