"""Idempotency, stale-generation, and optimistic concurrency helpers (v1.0.2)."""
from __future__ import annotations

import hashlib
import json
import sqlite3
from typing import Any

from app.db import utc_now_iso


class CanonicalAPIError(Exception):
    """Raised to emit the single canonical error envelope."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}


def compute_request_hash(method: str, path: str, body: dict[str, Any]) -> str:
    """Compute SHA-256 over canonical method + normalized path + canonical JSON body."""
    norm_path = path.rstrip("/") or "/"
    canonical_body = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    payload = f"{method.upper()}:{norm_path}:{canonical_body}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def check_idempotency_and_concurrency(
    conn: sqlite3.Connection,
    *,
    method: str,
    path: str,
    body: dict[str, Any],
    client_id: str,
    idempotency_key: str,
    request_generation: int,
    expected_state_version: int | None = None,
) -> tuple[int, str] | None:
    """Run canonical pre-mutation checks inside BEGIN IMMEDIATE transaction.

    Exact ordering:
    1. Hash canonical method + normalized path + canonical JSON body.
    2. Look up (client_id, idempotency_key) BEFORE stale-generation check.
    3. Match + same hash -> return (response_status, response_json) for replay.
    4. Match + different hash -> raise 409 IDEMPOTENCY_CONFLICT.
    5. No match + request_generation != current_generation -> raise 409 STALE_GENERATION.
    6. If expected_state_version is provided and != current state_version -> raise 409 STATE_CONFLICT.
    Returns None if this is a fresh, valid mutation.
    """
    req_hash = compute_request_hash(method, path, body)

    existing = conn.execute(
        "SELECT request_hash, response_status, response_json FROM idempotency_keys WHERE client_id = ? AND idempotency_key = ?",
        (client_id, idempotency_key),
    ).fetchone()

    if existing is not None:
        if existing["request_hash"] != req_hash:
            raise CanonicalAPIError(
                409,
                "IDEMPOTENCY_CONFLICT",
                "Idempotency key was already used with a different request payload or endpoint.",
                {"client_id": client_id, "idempotency_key": idempotency_key},
            )
        return int(existing["response_status"]), str(existing["response_json"])

    state_row = conn.execute(
        "SELECT state_version, scenario_generation FROM scenario_state WHERE id = 1"
    ).fetchone()
    current_ver = int(state_row["state_version"])
    current_gen = int(state_row["scenario_generation"])

    if request_generation != current_gen:
        raise CanonicalAPIError(
            409,
            "STALE_GENERATION",
            "This offline request belongs to an older scenario generation.",
            {"request_generation": request_generation, "current_generation": current_gen},
        )

    if expected_state_version is not None and expected_state_version != current_ver:
        raise CanonicalAPIError(
            409,
            "STATE_CONFLICT",
            "State version mismatch; refresh state and retry.",
            {
                "expected_state_version": expected_state_version,
                "current_state_version": current_ver,
            },
        )

    return None


def store_idempotency_result(
    conn: sqlite3.Connection,
    *,
    client_id: str,
    idempotency_key: str,
    scenario_generation: int,
    method: str,
    path: str,
    body: dict[str, Any],
    response_status: int,
    response_payload: dict[str, Any],
) -> None:
    """Persist idempotency record inside the same write transaction."""
    req_hash = compute_request_hash(method, path, body)
    conn.execute(
        """
        INSERT INTO idempotency_keys
        (client_id, idempotency_key, scenario_generation, request_hash, response_status, response_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            client_id,
            idempotency_key,
            scenario_generation,
            req_hash,
            response_status,
            json.dumps(response_payload),
            utc_now_iso(),
        ),
    )


def format_replay_response(stored_status: int, stored_json: str) -> tuple[int, dict[str, Any]]:
    """Deserialize stored response and set idempotent_replay=true if applicable."""
    payload = json.loads(stored_json)
    if isinstance(payload.get("data"), dict) and "idempotent_replay" in payload["data"]:
        payload["data"]["idempotent_replay"] = True
    # Per spec: repeating same key/body returns HTTP 200 for POST /api/sos (or original status)
    replay_status = 200 if stored_status == 201 else stored_status
    return replay_status, payload
