from __future__ import annotations

import os
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = Path(__file__).resolve().parents[1]
# One canonical portrait directory is shared by Vite and FastAPI/Expo Go.
HERO_ASSET_DIR = PROJECT_DIR / "web" / "public" / "heroes"
DATABASE_PATH = Path(os.getenv("SANCTUARY_DB_PATH", str(BACKEND_DIR / "data" / "sanctuary.db")))
UNIVERSE_COUNT = max(100, min(500, int(os.getenv("SANCTUARY_UNIVERSES", "100"))))
_DEFAULT_ORIGINS = (
    "http://localhost:5173,http://127.0.0.1:5173,"
    "http://localhost:19006,http://127.0.0.1:19006"
)
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", os.getenv("SANCTUARY_CORS_ORIGINS", _DEFAULT_ORIGINS)).split(",")
    if origin.strip()
]
