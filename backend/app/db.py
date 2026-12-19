"""SQLite database connection and transaction management for SANCTUARY OS."""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from app.config import SCHEMA_PATH, settings


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format with Z suffix."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def configure_connection(conn: sqlite3.Connection) -> sqlite3.Connection:
    """Apply canonical PRAGMA settings on every SQLite connection."""
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    """Open a configured SQLite connection."""
    path = db_path or settings.resolved_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
    return configure_connection(conn)


@contextmanager
def begin_immediate(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """Execute a single atomic BEGIN IMMEDIATE transaction, rolling back on any exception."""
    conn.execute("BEGIN IMMEDIATE;")
    try:
        yield conn
        conn.execute("COMMIT;")
    except Exception:
        try:
            conn.execute("ROLLBACK;")
        except sqlite3.Error:
            pass
        raise


def ensure_schema(conn: sqlite3.Connection) -> None:
    """Execute canonical shared/schema.sql DDL."""
    ddl = SCHEMA_PATH.read_text(encoding="utf-8")
    conn.executescript(ddl)
    # Re-apply PRAGMAs after executescript
    configure_connection(conn)
