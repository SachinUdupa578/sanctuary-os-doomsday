from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


class EventStore:
    """Small SQLite event and mission ledger; the graph remains in memory."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    def connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        return connection

    def initialize(self) -> None:
        with self.connect() as connection:
            connection.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_type TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS missions (
                    mission_id TEXT PRIMARY KEY,
                    hero_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS alerts (
                    alert_id TEXT PRIMARY KEY,
                    guest_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                """
            )

    def event(self, event_type: str, payload: dict[str, Any]) -> None:
        with self.connect() as connection:
            connection.execute(
                "INSERT INTO events(event_type, created_at, payload_json) VALUES (?, ?, ?)",
                (event_type, datetime.now(timezone.utc).isoformat(), json.dumps(payload)),
            )

    def alert(self, alert_id: str, guest_id: str, payload: dict[str, Any]) -> None:
        with self.connect() as connection:
            connection.execute(
                "INSERT OR REPLACE INTO alerts(alert_id, guest_id, created_at, payload_json) VALUES (?, ?, ?, ?)",
                (alert_id, guest_id, datetime.now(timezone.utc).isoformat(), json.dumps(payload)),
            )

    def mission(self, mission: dict[str, Any]) -> None:
        with self.connect() as connection:
            connection.execute(
                "INSERT OR REPLACE INTO missions(mission_id, hero_id, status, updated_at, payload_json) VALUES (?, ?, ?, ?, ?)",
                (mission["mission_id"], mission["hero_id"], mission["status"],
                 datetime.now(timezone.utc).isoformat(), json.dumps(mission)),
            )

    def recent_events(self, limit: int = 50) -> list[dict[str, Any]]:
        with self.connect() as connection:
            rows = connection.execute(
                "SELECT id,event_type,created_at,payload_json FROM events ORDER BY id DESC LIMIT ?",
                (max(1, min(limit, 200)),),
            ).fetchall()
        return [{"id": row["id"], "type": row["event_type"], "created_at": row["created_at"],
                 "payload": json.loads(row["payload_json"])} for row in rows]

    def reset_runtime(self) -> None:
        with self.connect() as connection:
            connection.execute("DELETE FROM events")
            connection.execute("DELETE FROM missions")
            connection.execute("DELETE FROM alerts")
