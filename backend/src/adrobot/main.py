"""App factory."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from adrobot.api.error_handlers import register_error_handlers
from adrobot.api.health import router as health_router
from adrobot.config import Settings, load_settings
from adrobot.db import create_engine, create_session_factory


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the app; with no `settings`, load them and fail naming any bad one."""
    resolved = settings if settings is not None else load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        engine = create_engine(resolved.database_url)
        app.state.settings = resolved
        app.state.session_factory = create_session_factory(engine)
        try:
            yield
        finally:
            await engine.dispose()

    app = FastAPI(title="Adrobot", lifespan=lifespan)
    register_error_handlers(app)
    app.include_router(health_router)
    return app
