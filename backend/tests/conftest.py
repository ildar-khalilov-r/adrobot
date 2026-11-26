from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.pool import StaticPool

from adrobot.api.dependencies import get_session_factory
from adrobot.config import Settings
from adrobot.db import Base, create_engine, create_session_factory
from adrobot.main import create_app


@pytest.fixture
def settings() -> Settings:
    return Settings(
        keitaro_api="https://keitaro.invalid/admin_api/v1",
        keitaro_api_key="test-key",
        database_url="sqlite+aiosqlite://",
    )


@pytest.fixture
async def session_factory(settings: Settings) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_engine(settings.database_url, poolclass=StaticPool)
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    yield create_session_factory(engine)
    await engine.dispose()


@pytest.fixture
def app(settings: Settings, session_factory: async_sessionmaker[AsyncSession]) -> FastAPI:
    application = create_app(settings)
    application.dependency_overrides[get_session_factory] = lambda: session_factory
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http
