import re
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from backend.utils.keys import is_public_key

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = "20261218000100"
DESK_MIGRATION = "20261218000300"
CHAT_MIGRATION = "20261218000200"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT / ".env", env_file_encoding="utf-8-sig", extra="ignore",
        hide_input_in_errors=True, str_strip_whitespace=True,
    )
    vercel: bool = False
    app_env: Literal["development", "test", "production"] = "development"
    app_timezone: str = "Asia/Kolkata"
    app_origin: str = "http://127.0.0.1:8000"
    gemini_api_key: SecretStr = SecretStr("")
    gemini_model: str = "gemini-3.1-flash-lite"

    google_client_id: str = ""
    google_client_secret: SecretStr = SecretStr("")
    google_redirect_uri: str = ""
    oauth_encryption_key: SecretStr = SecretStr("")
    supabase_service_role_key: SecretStr = SecretStr("")
    tavily_api_key: SecretStr = SecretStr("")
    allowed_user_ids: str = ""

    @property
    def google_ready(self):
        return all([self.google_client_id, self.google_client_secret.get_secret_value(),
                    len(self.oauth_encryption_key.get_secret_value()) >= 32,
                    self.supabase_service_role_key.get_secret_value(),
                    self.google_redirect_uri in ("",self.app_origin+"/google/callback")])

    @field_validator("gemini_model")
    @classmethod
    def valid_model(cls, value: str) -> str:
        if not value:
            return "gemini-3.1-flash-lite"
        if not re.fullmatch(r"gemini-[a-z0-9.-]{2,80}",value):
            raise ValueError("GEMINI_MODEL must be a Gemini model ID")
        return value

    supabase_url: str = ""
    supabase_anon_key: SecretStr = SecretStr("")

    @field_validator("app_timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Use an IANA timezone, for example Asia/Kolkata") from exc
        return value

    @field_validator("app_origin")
    @classmethod
    def valid_origin(cls, value: str) -> str:
        if not re.fullmatch(r"https?://[a-zA-Z0-9.\-]+(:[0-9]{1,5})?/?", value):
            raise ValueError("APP_ORIGIN must be a single web origin")
        return value.rstrip("/")

    @field_validator("supabase_url")
    @classmethod
    def valid_url(cls, value: str) -> str:
        if value and not re.fullmatch(
            r"(https://[a-z0-9-]+\.supabase\.co|http://(127\.0\.0\.1|localhost):[0-9]{1,5})/?", value
        ):
            raise ValueError("Use https://<project-ref>.supabase.co or a loopback Supabase URL")
        if value:
            _ = urlsplit(value).port
        return value.rstrip("/")

    @field_validator("supabase_anon_key")
    @classmethod
    def valid_key(cls, key: SecretStr) -> SecretStr:
        value = key.get_secret_value()
        if value and not is_public_key(value):
            raise ValueError("Use a publishable key or legacy anon key. Never use a privileged key.")
        return key

    @model_validator(mode="after")
    def production_check(self):
        if self.app_env == "production" and (
            not self.configured or not self.app_origin.startswith("https://")
            or not self.supabase_url.startswith("https://")
        ):
            raise ValueError("Production requires both Supabase values and HTTPS origins")
        return self

    @property
    def configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_anon_key.get_secret_value())
