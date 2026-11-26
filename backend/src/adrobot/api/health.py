"""Liveness route."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/api", tags=["health"])


class HealthResponse(BaseModel):
    """Body of `GET /api/health`."""

    status: Literal["ok"]


@router.get("/health")
async def health() -> HealthResponse:
    """Report that the process is serving requests."""
    return HealthResponse(status="ok")
