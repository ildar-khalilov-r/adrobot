"""Declarative base, async engine and session factory."""

from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import DateTime, Dialect, event
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import Pool
from sqlalchemy.sql.base import ReadOnlyColumnCollection
from sqlalchemy.sql.elements import KeyedColumnElement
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


async def upsert_by_stream_offer(
    session: AsyncSession,
    model: type[Base],
    rows: Sequence[Mapping[str, object]],
    set_: Callable[[ReadOnlyColumnCollection[str, KeyedColumnElement[Any]]], Mapping[str, object]],
) -> None:
    """Insert `rows`, or on a `(stream_id, offer_id)` clash update the row with `set_(excluded)`.

    NOTE: the clash target is the composite primary key, so a concurrent insert of the same row
    updates it instead of raising. Never commits.
    """
    if not rows:
        return
    statement = insert(model).values(list(rows))
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=["stream_id", "offer_id"], set_=set_(statement.excluded)
        )
    )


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
