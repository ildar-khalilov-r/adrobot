"""Domain exceptions raised by services; the API layer maps them to HTTP responses."""

from typing import Literal


class DomainError(Exception):
    """Base class of every error a use case raises on purpose."""


class NotFoundError(DomainError):
    """A requested resource does not exist."""


class ConflictError(DomainError):
    """The request conflicts with existing state."""


class InvalidInputError(DomainError):
    """The input is well-formed but violates a business rule."""


class KeitaroError(DomainError):
    """A Keitaro call failed: Keitaro answered with an error, was unreachable, or sent junk."""

    def __init__(self, endpoint: str, status: int | None, body: str) -> None:
        self.endpoint = endpoint
        self.status = status
        self.body = body
        outcome = "no response" if status is None else f"status {status}"
        super().__init__(f"Keitaro request {endpoint} failed ({outcome}): {body}")


class KeitaroBlockedError(KeitaroError):
    """Cloudflare in front of Keitaro rejected the request before it reached Keitaro."""


CreationStep = Literal["campaign", "geo_stream", "offer_stream"]
SaveStep = Literal["read_stream", "read_offers", "update_stream"]
KeitaroStep = CreationStep | SaveStep

STEP_LABELS: dict[KeitaroStep, str] = {
    "campaign": "campaign",
    "geo_stream": "geo stream",
    "offer_stream": "offer stream",
    "read_stream": "read stream",
    "read_offers": "read offers",
    "update_stream": "update stream",
}


class KeitaroStepError(DomainError):
    """A named step of a multi-call use case failed in Keitaro; `step` names it."""

    def __init__(self, step: KeitaroStep, cause: KeitaroError, message: str) -> None:
        self.step: KeitaroStep = step
        self.cause = cause
        super().__init__(message)


class StreamSaveError(KeitaroStepError):
    """A Keitaro call of the editor save failed; `step` names it, nothing was persisted."""

    def __init__(self, step: SaveStep, cause: KeitaroError) -> None:
        super().__init__(step, cause, f"Saving the stream failed at {STEP_LABELS[step]}: {cause}")


class CampaignCreationError(KeitaroStepError):
    """One step of the campaign creation failed in Keitaro; `step` names it.

    IMPORTANT: `orphaned_campaign_id` is set only when the rollback delete failed too, so the
    campaign may still exist in Keitaro. `unknown_campaign_name` is set when the campaign call got
    no usable answer, so a campaign may exist whose id we never learned.
    """

    def __init__(
        self,
        step: CreationStep,
        cause: KeitaroError,
        orphaned_campaign_id: int | None = None,
        unknown_campaign_name: str | None = None,
    ) -> None:
        self.orphaned_campaign_id = orphaned_campaign_id
        self.unknown_campaign_name = unknown_campaign_name
        message = f"Creating the {STEP_LABELS[step]} failed: {cause}"
        if orphaned_campaign_id is not None:
            message += (
                f". Rolling back also failed; campaign {orphaned_campaign_id} may remain in Keitaro"
            )
        if unknown_campaign_name is not None:
            message += (
                f". The campaign may exist in Keitaro under the name {unknown_campaign_name!r}"
                " and could not be rolled back"
            )
        super().__init__(step, cause, message)
