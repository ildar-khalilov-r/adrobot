import { useId, useState, type FormEvent } from "react";

import { useLanguage } from "@/i18n/language";

import {
  ApiError,
  useCreateCampaign,
  useCreateCampaignPending,
  type Option,
} from "@/api/client";
import { useCreatorLookups } from "@/api/lookups";
import { LookupCombobox } from "@/components/LookupCombobox";
import { ErrorMessage, ErrorText, Loading } from "@/components/StateViews";
import { useFlaggedIds } from "@/components/useFlaggedIds";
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
import { CreatorStreams, FieldError } from "@/creator/CreatorStreams";
import {
  EMPTY_CAMPAIGN,
  initialDraft,
  toRequest,
  validateCampaign,
  validateStreams,
  type CampaignErrors,
  type CampaignField,
  type CreatorDraft,
  type StreamErrors,
} from "@/creator/createDraft";
import { createdCampaignsPath, editorPath } from "@/routes/paths";

function serverFieldErrors(error: unknown) {
  const campaign: CampaignErrors = {};
  const streams: StreamErrors = {};
  if (error instanceof ApiError && error.status === 422) {
    for (const { loc, message } of error.fields) {
      const [root, field, detail] = loc;
      if (root !== "body") {
        continue;
      }
      if (field === "geo_stream" && (detail === "geo" || detail === "url")) {
        streams[detail] ??= message;
      } else if (field === "offer_stream" && detail === "offers") {
        streams.offers ??= message;
      } else if (field === "geo_stream" || field === "offer_stream") {
        campaign.streams = message;
      } else if (
        field === "name" ||
        field === "domain_id" ||
        field === "group_id" ||
        field === "traffic_source_id"
      ) {
        campaign[field] = message;
      } else {
        campaign.streams ??= message;
      }
    }
  }
  return { campaign, streams };
}

interface LookupFieldProps {
  label: string;
  field: CampaignField;
  value: string;
  error: string | undefined;
  options: Option[] | undefined;
  emptyMessage: string;
  onChange: (field: CampaignField, value: string) => void;
}

function LookupField({
  label,
  field,
  value,
  error,
  options,
  emptyMessage,
  onChange,
}: LookupFieldProps) {
  const errorId = `${field}-error`;
  return (
    <div className="grid gap-2">
      <Label htmlFor={field}>{label}</Label>
      <LookupCombobox
        id={field}
        options={options}
        value={Number(value) || null}
        onSelect={(id) => onChange(field, String(id))}
        aria-describedby={error ? errorId : undefined}
        emptyMessage={emptyMessage}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}

export function CreatorPage() {
  const { t } = useLanguage();
  const [form, setForm] = useState(EMPTY_CAMPAIGN);
  const [draft, setDraft] = useState(initialDraft);
  const [submitted, setSubmitted] = useState(false);
  const { any: hasRejected, onFlagChange: onRejectedChange } = useFlaggedIds();
  const failureId = useId();
  const create = useCreateCampaign();
  const creating = useCreateCampaignPending();
  const lookups = useCreatorLookups();
  const ready = lookups.status === "ready" ? lookups : undefined;

  const campaignValidation = validateCampaign(form, t);
  const streamValidation = validateStreams(draft, t);
  const serverErrors = serverFieldErrors(create.error);
  const fieldErrors = {
    ...serverErrors.campaign,
    ...(submitted ? campaignValidation : {}),
  };
  const immediateIssues = Object.values(streamValidation.immediate);
  const streamErrors: StreamErrors = {
    ...(submitted ? streamValidation.required : {}),
    ...streamValidation.immediate,
    ...serverErrors.streams,
  };
  if (
    hasRejected &&
    streamErrors.offers !== undefined &&
    immediateIssues.includes(streamErrors.offers)
  ) {
    delete streamErrors.offers;
  }
  const mustCorrectStream = immediateIssues.length > 0;
  const failure = create.error;

  function clearResponse() {
    if (create.isError || create.isSuccess) {
      create.reset();
    }
  }

  function setField(field: CampaignField, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    clearResponse();
  }

  function editDraft(next: CreatorDraft) {
    setDraft(next);
    clearResponse();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (creating || ready === undefined || hasRejected) {
      return;
    }
    setSubmitted(true);
    if (
      mustCorrectStream ||
      Object.keys(campaignValidation).length > 0 ||
      Object.keys(streamValidation.required).length > 0
    ) {
      return;
    }
    create.mutate(toRequest(form, draft), {
      onSuccess: () => {
        setForm(EMPTY_CAMPAIGN);
        setDraft(initialDraft());
        setSubmitted(false);
      },
    });
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{t("Creator")}</h1>
      {create.isSuccess && (
        <Alert variant="success" role="status">
          <AlertDescription>
            {t("Created campaign “{name}” (#{id}).", {
              name: create.data.name,
              id: create.data.campaign_id,
            })}{" "}
            <TextLink to={editorPath(create.data.campaign_id)}>
              {t("Edit")}
            </TextLink>
            {" · "}
            <TextLink to={createdCampaignsPath()}>
              {t("View created campaigns")}
            </TextLink>
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{t("New campaign")}</CardTitle>
          <CardDescription>
            {t("Configure the campaign and its streams in Keitaro.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <fieldset disabled={creating} className="min-w-0 space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="name">{t("Name")}</Label>
                <Input
                  id="name"
                  value={form.name}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? "name-error" : undefined}
                  onChange={(event) => setField("name", event.target.value)}
                />
                <FieldError id="name-error" message={fieldErrors.name} />
              </div>
              <LookupField
                label={t("Domain")}
                emptyMessage={t("No domain options in Keitaro")}
                field="domain_id"
                value={form.domain_id}
                error={fieldErrors.domain_id}
                options={ready?.domains}
                onChange={setField}
              />
              <LookupField
                label={t("Group")}
                emptyMessage={t("No group options in Keitaro")}
                field="group_id"
                value={form.group_id}
                error={fieldErrors.group_id}
                options={ready?.groups}
                onChange={setField}
              />
              <LookupField
                label={t("Traffic source")}
                emptyMessage={t("No traffic source options in Keitaro")}
                field="traffic_source_id"
                value={form.traffic_source_id}
                error={fieldErrors.traffic_source_id}
                options={ready?.trafficSources}
                onChange={setField}
              />
              <CreatorStreams
                draft={draft}
                errors={streamErrors}
                offers={ready?.offers}
                failedStep={
                  failure instanceof ApiError ? failure.step : undefined
                }
                failureId={failureId}
                onChange={editDraft}
                onRejectedChange={onRejectedChange}
              />
              <FieldError id="streams-error" message={fieldErrors.streams} />
            </fieldset>
            {lookups.status === "pending" && <Loading />}
            {lookups.status === "failed" && (
              <ErrorMessage error={lookups.error} onRetry={lookups.retry} />
            )}
            {failure && (
              <Alert variant="destructive" id={failureId}>
                <AlertDescription>
                  <ErrorText error={failure} />
                </AlertDescription>
              </Alert>
            )}
            {hasRejected && (
              <Alert variant="destructive">
                <AlertDescription>
                  {immediateIssues.length > 0 && (
                    <ul className="list-disc pl-5">
                      {immediateIssues.map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  )}
                  <p>{t("Create is disabled until this is fixed.")}</p>
                </AlertDescription>
              </Alert>
            )}
            <Button
              type="submit"
              className="justify-self-start"
              disabled={
                creating ||
                ready === undefined ||
                mustCorrectStream ||
                hasRejected
              }
            >
              {creating ? t("Creating…") : t("Create campaign")}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
