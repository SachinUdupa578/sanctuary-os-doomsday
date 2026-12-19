"""Configuration settings for SANCTUARY OS backend."""
from __future__ import annotations

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
SHARED_DIR = REPO_ROOT / "shared"
SCHEMA_PATH = SHARED_DIR / "schema.sql"
SCENARIO_PATH = SHARED_DIR / "scenario.json"
ML_ARTIFACTS_DIR = BACKEND_DIR / "app" / "ml" / "artifacts"


class Settings(BaseSettings):
    """Runtime settings loaded from backend/.env or environment variables."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    SANCTUARY_HOST: str = "0.0.0.0"
    SANCTUARY_PORT: int = 8000
    SANCTUARY_DB_PATH: str = "./data/sanctuary.db"
    SANCTUARY_COORDINATOR_TOKEN: str = "sanctuary-demo-token"

    def resolved_db_path(self) -> Path:
        """Resolve SANCTUARY_DB_PATH relative to backend/ when not absolute."""
        p = Path(self.SANCTUARY_DB_PATH)
        if not p.is_absolute():
            p = (BACKEND_DIR / p).resolve()
        return p


settings = Settings()
