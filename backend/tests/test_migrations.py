from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, inspect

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
        assert {"created_campaigns", "stream_offer_pins", "removed_offers"} <= tables
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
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
