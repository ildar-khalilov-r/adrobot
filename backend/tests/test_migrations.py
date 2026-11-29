from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from adrobot.config import BACKEND_DIR

# NOTE: importing `adrobot.models` registers every table on `Base.metadata`.
from adrobot.models import Base


def upgrade_config(database: Path, monkeypatch: pytest.MonkeyPatch) -> Config:
    monkeypatch.setenv("KEITARO_API", "https://keitaro.invalid/admin_api/v1")
    monkeypatch.setenv("KEITARO_API_KEY", "test-key")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{database.as_posix()}")
    config = Config()
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return config


def test_migrations_build_the_schema_the_models_declare(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = tmp_path / "migrated.db"
    command.upgrade(upgrade_config(database, monkeypatch), "head")

    engine = create_engine(f"sqlite:///{database.as_posix()}")
    with engine.connect() as connection:
        tables = set(inspect(connection).get_table_names())
        assert {
            "created_campaigns",
            "stream_offer_pins",
            "removed_offers",
            "stream_seen_offers",
            "stream_observations",
        } <= tables
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
    engine.dispose()


def test_stream_observations_backfill_and_preserve_editor_data_on_downgrade(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = tmp_path / "migrated.db"
    config = upgrade_config(database, monkeypatch)
    command.upgrade(config, "0003")
    engine = create_engine(f"sqlite:///{database.as_posix()}")
    older = "2026-11-20 09:00:00.000000"
    newer = "2026-11-20 10:00:00.000000"
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO stream_seen_offers VALUES (50, 1, :older), (50, 2, :newer)"),
            {"older": older, "newer": newer},
        )
        connection.execute(text("INSERT INTO stream_offer_pins VALUES (50, 2, 40)"))
        connection.execute(
            text("INSERT INTO removed_offers VALUES (50, 3, :older, 'keitaro', 25)"),
            {"older": older},
        )

    command.upgrade(config, "head")
    with engine.connect() as connection:
        assert connection.execute(text("SELECT * FROM stream_observations")).all() == [(50, newer)]

    command.downgrade(config, "0003")
    with engine.connect() as connection:
        assert not inspect(connection).has_table("stream_observations")
        assert connection.execute(
            text("SELECT * FROM stream_seen_offers ORDER BY offer_id")
        ).all() == [
            (50, 1, older),
            (50, 2, newer),
        ]
        assert connection.execute(text("SELECT * FROM stream_offer_pins")).all() == [(50, 2, 40)]
        assert connection.execute(text("SELECT * FROM removed_offers")).all() == [
            (50, 3, older, "keitaro", 25)
        ]
    engine.dispose()


def test_upgrade_from_0002_keeps_removed_offers_as_editor_rows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = tmp_path / "migrated.db"
    config = upgrade_config(database, monkeypatch)
    command.upgrade(config, "0002")
    engine = create_engine(f"sqlite:///{database.as_posix()}")
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO removed_offers VALUES (50, 2, '2026-11-20 10:00:00.000000')")
        )

    command.upgrade(config, "head")

    with engine.connect() as connection:
        rows = connection.execute(
            text("SELECT stream_id, offer_id, origin, pinned_share FROM removed_offers")
        )
        assert rows.all() == [(50, 2, "editor", None)]
        with pytest.raises(IntegrityError):
            connection.execute(
                text(
                    "INSERT INTO removed_offers (stream_id, offer_id, removed_at, origin) "
                    "VALUES (50, 3, '2026-11-20', 'elsewhere')"
                )
            )
    engine.dispose()


@pytest.mark.parametrize("pinned_share", [-1, 101])
def test_removed_offers_pinned_share_is_checked_to_0_100(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pinned_share: int
) -> None:
    database = tmp_path / "migrated.db"
    command.upgrade(upgrade_config(database, monkeypatch), "head")
    engine = create_engine(f"sqlite:///{database.as_posix()}")

    with engine.connect() as connection, pytest.raises(IntegrityError):
        connection.execute(
            text(
                "INSERT INTO removed_offers (stream_id, offer_id, removed_at, pinned_share) "
                f"VALUES (50, 3, '2026-11-20', {pinned_share})"
            )
        )
    engine.dispose()


def test_downgrade_to_0002_keeps_removed_offer_rows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = tmp_path / "migrated.db"
    config = upgrade_config(database, monkeypatch)
    command.upgrade(config, "head")
    engine = create_engine(f"sqlite:///{database.as_posix()}")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO removed_offers (stream_id, offer_id, removed_at, pinned_share) "
                "VALUES (50, 2, '2026-11-20 10:00:00.000000', 30)"
            )
        )

    command.downgrade(config, "0002")

    with engine.connect() as connection:
        assert connection.execute(text("SELECT stream_id, offer_id FROM removed_offers")).all() == [
            (50, 2)
        ]
        columns = {c["name"] for c in inspect(connection).get_columns("removed_offers")}
        assert columns == {"stream_id", "offer_id", "removed_at"}
    engine.dispose()


def test_downgrade_removes_the_tables(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    database = tmp_path / "migrated.db"
    config = upgrade_config(database, monkeypatch)
    command.upgrade(config, "head")

    command.downgrade(config, "base")

    engine = create_engine(f"sqlite:///{database.as_posix()}")
    with engine.connect() as connection:
        assert inspect(connection).get_table_names() == ["alembic_version"]
    engine.dispose()
