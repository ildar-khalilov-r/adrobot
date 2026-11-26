"""Declarative base, async engine and session factory."""

from datetime import UTC, datetime

from sqlalchemy import DateTime, Dialect, event
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import Pool
from sqlalchemy.types import TypeDecorator


class Base(DeclarativeBase):
    """Declarative base of every persisted model."""


class UTCDateTime(TypeDecorator[datetime]):
    """A timezone-aware UTC datetime column.

    IMPORTANT: SQLite stores the value without its offset and returns it naive, so reads attach UTC
    here; writes reject a naive datetime and convert an aware one to UTC.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Convert an aware datetime to UTC before it is stored."""
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetime: pass a timezone-aware value")
        return value.astimezone(UTC)

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Attach UTC to a stored value that came back naive."""
        if value is None or value.tzinfo is not None:
            return value
        return value.replace(tzinfo=UTC)


def create_engine(database_url: str, poolclass: type[Pool] | None = None) -> AsyncEngine:
    """Create the async engine for `database_url`, with SQLite foreign keys enforced."""
    engine = create_async_engine(database_url, poolclass=poolclass)

    @event.listens_for(engine.sync_engine, "connect")
    def enable_foreign_keys(dbapi_connection: DBAPIConnection, _record: object) -> None:  # pyright: ignore[reportUnusedFunction]
        # NOTE: SQLite ignores foreign keys unless every connection opts in.
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Create a session factory whose objects stay readable after commit."""
    return async_sessionmaker(engine, expire_on_commit=False)
