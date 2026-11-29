"""FastAPI dependencies that hand request handlers what the app built at startup."""

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from adrobot.config import Settings
from adrobot.keitaro.client import KeitaroClient
from adrobot.services.stream_locks import StreamLocks


def get_settings(request: Request) -> Settings:
    """Return the settings the app was started with."""
    settings: Settings = request.app.state.settings
    return settings


def get_session_factory(request: Request) -> async_sessionmaker[AsyncSession]:
    """Return the session factory created at startup."""
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    return factory


def get_keitaro_client(request: Request) -> KeitaroClient:
    """Return the Keitaro client created at startup, shared by all requests."""
    client: KeitaroClient = request.app.state.keitaro
    return client


def get_stream_locks(request: Request) -> StreamLocks:
    """Return the app's shared per-stream locks."""
    locks: StreamLocks = request.app.state.stream_locks
    return locks


async def get_session(
    factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> AsyncIterator[AsyncSession]:
    """Yield one session per request and close it afterwards, never committing (D16)."""
    async with factory() as session:
        yield session
