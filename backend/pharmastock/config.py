from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-only-secret-change-me"


class Settings(BaseSettings):
    """Configuration read from environment variables prefixed with PHARMA_."""

    model_config = SettingsConfigDict(env_file=".env", env_prefix="PHARMA_", extra="ignore")

    environment: str = "development"
    database_url: str = "sqlite:///./pharmastock.db"
    secret_key: str = DEV_SECRET
    session_hours: int = 12
    cookie_secure: bool = False
    cors_origins: list[str] = ["http://localhost:3000"]
    public_app_url: str = "http://localhost:3000"

    email_backend: str = "console"  # "console" logs emails, "smtp" sends them
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "PharmaStock <no-reply@pharmastock.local>"

    rate_limit_enabled: bool = True

    @model_validator(mode="after")
    def _check_production(self) -> "Settings":
        if self.environment == "production":
            if self.secret_key == DEV_SECRET or len(self.secret_key) < 32:
                raise ValueError("set PHARMA_SECRET_KEY to a random value of at least 32 characters")
            if not self.cookie_secure:
                raise ValueError("PHARMA_COOKIE_SECURE must be true in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
