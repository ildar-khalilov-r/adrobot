from pathlib import Path

import pytest

from adrobot.config import ConfigError, load_settings


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("KEITARO_API", raising=False)
    monkeypatch.delenv("KEITARO_API_KEY", raising=False)


def test_missing_settings_fail_naming_each() -> None:
    with pytest.raises(ConfigError) as caught:
        load_settings(env_file=None)

    assert "KEITARO_API " in str(caught.value)
    assert "KEITARO_API_KEY" in str(caught.value)


def test_empty_settings_fail_naming_each(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text("KEITARO_API=\nKEITARO_API_KEY=\n", encoding="utf-8")

    with pytest.raises(ConfigError, match=r"KEITARO_API\b.*KEITARO_API_KEY"):
        load_settings(env_file=env_file)


def test_settings_load_from_env_file(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text("KEITARO_API=https://k.invalid\nKEITARO_API_KEY=secret\n", encoding="utf-8")

    settings = load_settings(env_file=env_file)

    assert settings.keitaro_api == "https://k.invalid"
    assert settings.keitaro_api_key == "secret"
    assert settings.database_url.startswith("sqlite+aiosqlite:///")


@pytest.mark.parametrize(
    "value",
    [
        "missing-scheme",
        "https:example.com",
        "https:///example.com",
        "ftp://example.com",
        "http://host:99999",
    ],
)
def test_malformed_keitaro_url_fails_with_the_setting_name(
    value: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("KEITARO_API", value)
    monkeypatch.setenv("KEITARO_API_KEY", "test-key")

    with pytest.raises(ConfigError, match=r"\bKEITARO_API\b"):
        load_settings(env_file=None)


def test_loopback_http_url_retains_the_port_and_base_path(monkeypatch: pytest.MonkeyPatch) -> None:
    url = "http://127.0.0.1:8080/admin_api/v1"
    monkeypatch.setenv("KEITARO_API", url)
    monkeypatch.setenv("KEITARO_API_KEY", "test-key")

    assert load_settings(env_file=None).keitaro_api == url
