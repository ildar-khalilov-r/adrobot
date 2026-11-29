"""App factory."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from adrobot.api.campaigns import router as campaigns_router
from adrobot.api.editor import router as editor_router
from adrobot.api.error_handlers import register_error_handlers
from adrobot.api.health import router as health_router
from adrobot.api.lookups import router as lookups_router
from adrobot.config import Settings, load_settings
from adrobot.db import create_engine, create_session_factory
from adrobot.keitaro.client import KeitaroClient, build_http_client
from adrobot.services.stream_locks import StreamLocks


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the app; with no `settings`, load them and fail naming any bad one."""
    resolved = settings if settings is not None else load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        engine = create_engine(resolved.database_url)
        app.state.settings = resolved
        app.state.session_factory = create_session_factory(engine)
        try:
            async with build_http_client(resolved) as http:
                app.state.keitaro = KeitaroClient(http)
                yield
        finally:
            await engine.dispose()

    app = FastAPI(title="Adrobot", lifespan=lifespan)
    app.state.stream_locks = StreamLocks()
    register_error_handlers(app)
    app.include_router(health_router)
    app.include_router(campaigns_router)
    app.include_router(editor_router)
    app.include_router(lookups_router)
    return app
