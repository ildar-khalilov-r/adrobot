"""The one place errors become HTTP responses, all in the `ErrorBody` shape."""

import logging
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from adrobot.api.schemas import ErrorBody, FieldError
from adrobot.errors import (
    CampaignCreationError,
    ConflictError,
    DomainError,
    InvalidInputError,
    KeitaroError,
    NotFoundError,
)

logger = logging.getLogger(__name__)

STATUS_BY_ERROR: dict[type[DomainError], int] = {
    NotFoundError: 404,
    ConflictError: 409,
    InvalidInputError: 422,
    KeitaroError: 502,
}

INTERNAL_ERROR_MESSAGE = "Internal error"


def render(status: int, body: ErrorBody) -> JSONResponse:
    """Serialize `body` without its unset `fields`."""
    return JSONResponse(body.model_dump(exclude_none=True), status_code=status)


def domain_error_handler(status: int) -> Callable[[Request, Exception], Awaitable[JSONResponse]]:
    """Build the handler rendering a mapped domain error with `status` and its message."""

    async def handle(_request: Request, exc: Exception) -> JSONResponse:
        return render(status, ErrorBody(error=str(exc)))

    return handle


async def handle_campaign_creation_error(_request: Request, exc: Exception) -> JSONResponse:
    """Render a failed creation step as 502, naming the step in `step` and in the message."""
    assert isinstance(exc, CampaignCreationError)
    return render(502, ErrorBody(error=str(exc), step=exc.step))


async def handle_unmapped_domain_error(_request: Request, exc: Exception) -> JSONResponse:
    """Render a domain error with no mapped status as a generic 500 and log it."""
    logger.error("Unmapped domain error", exc_info=exc)
    return render(500, ErrorBody(error=INTERNAL_ERROR_MESSAGE))


async def handle_validation_error(_request: Request, exc: Exception) -> JSONResponse:
    """Render a request validation failure as 422 with one `FieldError` per problem."""
    assert isinstance(exc, RequestValidationError)
    fields = [FieldError(loc=list(error["loc"]), message=error["msg"]) for error in exc.errors()]
    return render(422, ErrorBody(error="Request validation failed", fields=fields))


async def handle_http_exception(_request: Request, exc: Exception) -> JSONResponse:
    """Render a framework HTTP error (404 route, 405 method, ...) as `{"error": ...}`."""
    assert isinstance(exc, StarletteHTTPException)
    return render(exc.status_code, ErrorBody(error=str(exc.detail)))


async def handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
    """Render any other exception as a generic 500 and log it."""
    logger.error("Unhandled exception", exc_info=exc)
    return render(500, ErrorBody(error=INTERNAL_ERROR_MESSAGE))


def register_error_handlers(app: FastAPI) -> None:
    """Attach every error handler to `app`; Starlette picks the nearest class in the MRO."""
    for kind, status in STATUS_BY_ERROR.items():
        app.add_exception_handler(kind, domain_error_handler(status))
    app.add_exception_handler(CampaignCreationError, handle_campaign_creation_error)
    app.add_exception_handler(DomainError, handle_unmapped_domain_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(Exception, handle_unexpected_error)
