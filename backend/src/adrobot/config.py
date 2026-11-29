"""Application settings; the only module that reads the environment."""

from pathlib import Path
from urllib.parse import urlsplit

from pydantic import AnyHttpUrl, Field, TypeAdapter, ValidationError, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR.parent / ".env"
DEFAULT_DATABASE_URL = f"sqlite+aiosqlite:///{(BACKEND_DIR / 'adrobot.db').as_posix()}"
_HTTP_URL = TypeAdapter(AnyHttpUrl)


class ConfigError(Exception):
    """Raised at startup when a required setting is missing or malformed."""


class Settings(BaseSettings):
    """Typed settings loaded from the process environment and the repo-root `.env`."""

    model_config = SettingsConfigDict(env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore")

    keitaro_api: str = Field(min_length=1)
    keitaro_api_key: str = Field(min_length=1)
    database_url: str = DEFAULT_DATABASE_URL

    @field_validator("keitaro_api")
    @classmethod
    def validate_keitaro_api(cls, value: str) -> str:
        """Require an absolute HTTP(S) URL for the Keitaro client."""
        try:
            parts = urlsplit(value)
        except ValueError:
            raise ValueError("must be an absolute HTTP(S) URL") from None
        if value != value.strip() or parts.scheme not in {"http", "https"} or not parts.hostname:
            raise ValueError("must be an absolute HTTP(S) URL")
        _HTTP_URL.validate_python(value)
        return value


def load_settings(env_file: Path | None = ENV_FILE) -> Settings:
    """Build settings from the environment and `env_file`, naming every bad one on failure."""
    try:
        # NOTE: required fields are filled from the environment, which pyright cannot see.
        return Settings(_env_file=env_file)  # pyright: ignore[reportCallIssue]
    except ValidationError as exc:
        problems = ", ".join(
            f"{'.'.join(str(part) for part in error['loc']).upper()} ({error['msg']})"
            for error in exc.errors()
        )
        raise ConfigError(f"Invalid configuration: {problems}") from None
