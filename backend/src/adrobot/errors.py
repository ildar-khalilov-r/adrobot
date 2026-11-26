"""Domain exceptions raised by services; the API layer maps them to HTTP responses."""


class DomainError(Exception):
    """Base class of every error a use case raises on purpose."""


class NotFoundError(DomainError):
    """A requested resource does not exist."""


class ConflictError(DomainError):
    """The request conflicts with existing state."""


class InvalidInputError(DomainError):
    """The input is well-formed but violates a business rule."""
