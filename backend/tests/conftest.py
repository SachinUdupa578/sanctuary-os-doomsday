"""Pytest fixtures for SANCTUARY OS backend tests."""
from __future__ import annotations

from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


COORDINATOR_HEADERS = {"X-Coordinator-Token": settings.SANCTUARY_COORDINATOR_TOKEN}


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_sanctuary.db"
    monkeypatch.setattr(settings, "SANCTUARY_DB_PATH", str(db_file))
    with TestClient(app) as tc:
        yield tc
