"""SANCTUARY OS FastAPI Backend (Canonical v1.0.2).

Single-worker Uvicorn server with SQLite WAL + BEGIN IMMEDIATE transactions,
server-owned asyncio simulation scheduler, real ML inference/fallback,
and all 23 canonical REST endpoints.
"""
from __future__ import annotations

import asyncio
import json
import sqlite3
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.db import begin_immediate, ensure_schema, get_connection, utc_now_iso
from app.ml.inference import registry
from app.schemas import (
    AssignmentUpdateRequest,
    DemoResetRequest,
    HazardReportCreateRequest,
    HazardReportReviewRequest,
    ResourceAllocateRequest,
    RoutePlanRequest,
    ScenarioApplyRequest,
    ShelterOccupancyRequest,
    SimulationControlRequest,
    SimulationStepRequest,
    SOSCreateRequest,
    SOSOverrideRequest,
    ZoneOverrideRequest,
)
from app.services.idempotency import (
    CanonicalAPIError,
    check_idempotency_and_concurrency,
    format_replay_response,
    store_idempotency_result,
)
from app.services.replanner import PRIORITY_RANK, _log_event, replan_all
from app.services.resources import commit_allocation_plan, compute_allocation_plan
from app.services.router import find_best_route
from app.services.seed import ensure_seeded, reset_world
from app.services.simulation import (
    build_base_adjacency,
    clamp,
    compute_neighbour_averages,
    derive_effective_status,
    derive_zone_status,
    step_world,
)


sim_lock = asyncio.Lock()


def _get_state_meta(conn: sqlite3.Connection) -> tuple[int, int]:
    row = conn.execute(
        "SELECT state_version, scenario_generation FROM scenario_state WHERE id = 1"
    ).fetchone()
    if row is None:
        return 1, 1
    return int(row["state_version"]), int(row["scenario_generation"])


def _envelope(data: Any, state_version: int, scenario_generation: int) -> dict[str, Any]:
    return {
        "state_version": state_version,
        "scenario_generation": scenario_generation,
        "data": data,
    }


def _serialize_zone(row: sqlite3.Row | dict[str, Any], thresholds: dict[str, Any] | None = None) -> dict[str, Any]:
    z = dict(row)
    haz = float(z["hazard_intensity"])
    curr = derive_zone_status(haz, thresholds)
    eff = derive_effective_status(haz, z["override_status"], thresholds)
    return {
        "id": z["id"],
        "name": z["name"],
        "x": float(z["x"]),
        "y": float(z["y"]),
        "population": int(z["population"]),
        "population_density": float(z["population_density"]),
        "hazard_intensity": round(haz, 6),
        "source_intensity": round(float(z["source_intensity"]), 6),
        "neighbour_hazard_avg": round(float(z["neighbour_hazard_avg"]), 6),
        "hazard_trend": round(float(z["hazard_trend"]), 6),
        "structural_stability": round(float(z["structural_stability"]), 6),
        "disruption_level": round(float(z["disruption_level"]), 6),
        "mitigation_level": round(float(z["mitigation_level"]), 6),
        "extra_hazard_intensity": round(float(z["extra_hazard_intensity"]), 6),
        "current_status": curr,
        "override_status": z["override_status"],
        "effective_status": eff,
        "predicted_next_status": z["predicted_next_status"],
        "p_safe": float(z["p_safe"]),
        "p_warning": float(z["p_warning"]),
        "p_dangerous": float(z["p_dangerous"]),
        "risk_confidence": float(z["risk_confidence"]),
        "model_a_status": registry.model_a_status,
        "updated_at": z["updated_at"],
    }


def _serialize_road(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "from_zone_id": row["from_zone_id"],
        "to_zone_id": row["to_zone_id"],
        "distance_units": float(row["distance_units"]),
        "is_blocked": bool(row["is_blocked"]),
        "updated_at": row["updated_at"],
    }


def _serialize_shelter(row: sqlite3.Row) -> dict[str, Any]:
    occ = int(row["occupancy"])
    res_cap = int(row["reserved_capacity"])
    headcount = occ + res_cap
    food_need = max(10, int(round(headcount * 2.0)))
    energy_need = max(10, int(round(headcount * 1.5)))
    medical_need = max(10, int(round(headcount * 1.0)))
    food_stock = int(row["food_stock"])
    energy_stock = int(row["energy_stock"])
    medical_stock = int(row["medical_stock"])
    return {
        "id": row["id"],
        "name": row["name"],
        "zone_id": row["zone_id"],
        "capacity": int(row["capacity"]),
        "occupancy": occ,
        "reserved_capacity": res_cap,
        "available_capacity": int(row["available_capacity"]),
        "over_capacity_commitment": bool(row["over_capacity_commitment"]),
        "operational_status": row["operational_status"],
        "shelter_status": row["derived_status"],
        "food_stock": food_stock,
        "energy_stock": energy_stock,
        "medical_stock": medical_stock,
        "shortage": {
            "food_shortage": max(0, food_need - food_stock),
            "energy_shortage": max(0, energy_need - energy_stock),
            "medical_shortage": max(0, medical_need - medical_stock),
        },
        "updated_at": row["updated_at"],
    }


def _serialize_sos(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "client_id": row["client_id"],
        "idempotency_key": row["idempotency_key"],
        "scenario_generation": int(row["scenario_generation"]),
        "zone_id": row["zone_id"],
        "group_size": int(row["group_size"]),
        "injury_level": int(row["injury_level"]),
        "mobility_limit": int(row["mobility_limit"]),
        "supply_need": row["supply_need"],
        "note": row["note"],
        "source": row["source"],
        "predicted_priority": row["predicted_priority"],
        "triage_score": float(row["triage_score"]),
        "triage_confidence": float(row["triage_confidence"]),
        "needs_manual_review": bool(row["needs_manual_review"]),
        "manual_priority": row["manual_priority"],
        "manual_priority_reason": row["manual_priority_reason"],
        "effective_priority": row["effective_priority"],
        "status": row["status"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _serialize_assignment(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "sos_id": row["sos_id"],
        "shelter_id": row["shelter_id"],
        "group_size": int(row["group_size"]),
        "route_path": json.loads(row["route_path_json"] or "[]"),
        "road_ids": json.loads(row["route_road_ids_json"] or "[]"),
        "total_cost": float(row["total_cost"]) if row["total_cost"] is not None else None,
        "status": row["status"],
        "route_version": int(row["route_version"]),
        "previous_shelter_id": row["previous_shelter_id"],
        "reroute_reason": row["reroute_reason"],
        "pinned_by_coordinator": bool(row["pinned_by_coordinator"]),
        "responder_id": row["responder_id"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _serialize_hazard_report(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "client_id": row["client_id"],
        "idempotency_key": row["idempotency_key"],
        "scenario_generation": int(row["scenario_generation"]),
        "zone_id": row["zone_id"],
        "road_id": row["road_id"],
        "hazard_type": row["hazard_type"],
        "severity": int(row["severity"]),
        "note": row["note"],
        "source": row["source"],
        "review_status": row["review_status"],
        "created_at": row["created_at"],
        "reviewed_at": row["reviewed_at"],
        "reviewed_by": row["reviewed_by"],
    }


def _fetch_zones_serialized(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    state_row = conn.execute("SELECT scenario_config_json FROM scenario_state WHERE id = 1").fetchone()
    cfg = json.loads(state_row["scenario_config_json"] or "{}") if state_row else {}
    thresholds = cfg.get("simulation", {}).get("thresholds")
    rows = conn.execute("SELECT * FROM zones ORDER BY id ASC").fetchall()
    return [_serialize_zone(r, thresholds) for r in rows]


def _fetch_shelters_serialized(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT s.*, scs.reserved_capacity, scs.available_capacity,
               scs.over_capacity_commitment, scs.derived_status
        FROM shelters s
        JOIN shelter_capacity_summary scs ON scs.shelter_id = s.id
        ORDER BY s.id ASC
        """
    ).fetchall()
    return [_serialize_shelter(r) for r in rows]


def _fetch_sos_serialized(conn: sqlite3.Connection, status: str | None = None) -> list[dict[str, Any]]:
    if status is not None:
        rows = conn.execute("SELECT * FROM sos_reports WHERE status = ?", (status,)).fetchall()
    else:
        rows = conn.execute("SELECT * FROM sos_reports").fetchall()
    items = [_serialize_sos(r) for r in rows]
    items.sort(key=lambda s: (-PRIORITY_RANK[s["effective_priority"]], s["created_at"], s["id"]))
    return items


def _build_full_state_data(conn: sqlite3.Connection) -> dict[str, Any]:
    state_row = conn.execute("SELECT * FROM scenario_state WHERE id = 1").fetchone()
    roads = [_serialize_road(r) for r in conn.execute("SELECT * FROM roads ORDER BY id ASC").fetchall()]
    depots = [dict(r) for r in conn.execute("SELECT * FROM depots ORDER BY id ASC").fetchall()]
    assignments = [
        _serialize_assignment(r)
        for r in conn.execute("SELECT * FROM assignments ORDER BY created_at ASC, id ASC").fetchall()
    ]
    events_rows = conn.execute(
        """
        SELECT * FROM event_log
        WHERE scenario_generation = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 50
        """,
        (int(state_row["scenario_generation"]),),
    ).fetchall()
    recent_events = [
        {
            "id": e["id"],
            "scenario_generation": int(e["scenario_generation"]),
            "simulation_tick": int(e["simulation_tick"]),
            "event_type": e["event_type"],
            "severity": e["severity"],
            "message": e["message"],
            "payload": json.loads(e["payload_json"] or "{}"),
            "created_at": e["created_at"],
        }
        for e in events_rows
    ]
    hazard_reports = [
        _serialize_hazard_report(r)
        for r in conn.execute("SELECT * FROM hazard_reports ORDER BY created_at DESC, id DESC").fetchall()
    ]
    return {
        "simulation": {
            "simulation_tick": int(state_row["simulation_tick"]),
            "simulation_running": bool(state_row["simulation_running"]),
            "tick_interval_ms": int(state_row["tick_interval_ms"]),
            "comms_blackout": bool(state_row["comms_blackout"]),
            "model_a_status": state_row["model_a_status"],
            "model_b_status": state_row["model_b_status"],
            "last_tick_at": state_row["last_tick_at"],
        },
        "zones": _fetch_zones_serialized(conn),
        "roads": roads,
        "shelters": _fetch_shelters_serialized(conn),
        "depots": depots,
        "sos_reports": _fetch_sos_serialized(conn),
        "assignments": assignments,
        "hazard_reports": hazard_reports,
        "recent_events": recent_events,
    }


def _execute_simulation_tick(conn: sqlite3.Connection, trigger: str) -> dict[str, Any]:
    """Execute one deterministic tick inside an active BEGIN IMMEDIATE transaction."""
    now = utc_now_iso()
    state_row = conn.execute("SELECT * FROM scenario_state WHERE id = 1").fetchone()
    scenario_cfg = json.loads(state_row["scenario_config_json"] or "{}")
    thresholds = scenario_cfg.get("simulation", {}).get("thresholds")
    from_tick = int(state_row["simulation_tick"])
    to_tick = from_tick + 1
    gen = int(state_row["scenario_generation"])

    zone_rows = [dict(r) for r in conn.execute("SELECT * FROM zones ORDER BY id ASC").fetchall()]
    road_rows = [dict(r) for r in conn.execute("SELECT * FROM roads ORDER BY id ASC").fetchall()]

    prev_snap = {"zones": zone_rows, "roads": road_rows, "simulation_tick": from_tick}
    next_snap = step_world(prev_snap, scenario_cfg)

    prev_by_id = {z["id"]: z for z in zone_rows}
    for nz in next_snap["zones"]:
        pz = prev_by_id[nz["id"]]
        actual_status = nz["current_status"]
        # Record predicted-vs-actual comparison (old prediction for t+1 vs actual at t+1)
        conn.execute(
            """
            INSERT INTO simulation_history
            (scenario_generation, from_tick, to_tick, zone_id, hazard_before, hazard_after,
             predicted_next_status, actual_next_status, p_safe, p_warning, p_dangerous,
             model_status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                gen,
                from_tick,
                to_tick,
                nz["id"],
                float(pz["hazard_intensity"]),
                float(nz["hazard_intensity"]),
                pz["predicted_next_status"],
                actual_status,
                float(pz["p_safe"]),
                float(pz["p_warning"]),
                float(pz["p_dangerous"]),
                state_row["model_a_status"],
                now,
            ),
        )
        conn.execute(
            """
            UPDATE zones
            SET hazard_intensity = ?, source_intensity = ?, neighbour_hazard_avg = ?,
                hazard_trend = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                float(nz["hazard_intensity"]),
                float(nz["source_intensity"]),
                float(nz["neighbour_hazard_avg"]),
                float(nz["hazard_trend"]),
                now,
                nz["id"],
            ),
        )

    new_ver = int(state_row["state_version"]) + 1
    conn.execute(
        """
        UPDATE scenario_state
        SET simulation_tick = ?, state_version = ?, last_tick_at = ?, updated_at = ?
        WHERE id = 1
        """,
        (to_tick, new_ver, now, now),
    )

    replan_summary = replan_all(conn, reason=f"simulation_tick_{trigger}", changed_ids=[])
    _log_event(
        conn,
        gen,
        to_tick,
        "simulation_tick",
        "info",
        f"Simulation advanced from tick {from_tick} to {to_tick} ({trigger}).",
        {"from_tick": from_tick, "to_tick": to_tick, "trigger": trigger},
    )
    return {
        "from_tick": from_tick,
        "to_tick": to_tick,
        "state_version": new_ver,
        "scenario_generation": gen,
        "replan_summary": replan_summary,
    }


async def _scheduler_loop() -> None:
    """Single-process background simulation loop guarded by sim_lock."""
    while True:
        sleep_sec = 5.0
        try:
            async with sim_lock:
                conn = get_connection()
                try:
                    row = conn.execute(
                        "SELECT simulation_running, tick_interval_ms FROM scenario_state WHERE id = 1"
                    ).fetchone()
                    if row is not None:
                        sleep_sec = max(1.0, int(row["tick_interval_ms"]) / 1000.0)
                        if int(row["simulation_running"]) == 1:
                            with begin_immediate(conn):
                                _execute_simulation_tick(conn, trigger="scheduler")
                finally:
                    conn.close()
        except asyncio.CancelledError:
            raise
        except Exception:
            pass
        await asyncio.sleep(sleep_sec)


@asynccontextmanager
async def lifespan(app: FastAPI):
    registry.reload()
    conn = get_connection()
    try:
        ensure_schema(conn)
        with begin_immediate(conn):
            ensure_seeded(conn)
    finally:
        conn.close()

    task = asyncio.create_task(_scheduler_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(title="SANCTUARY OS Backend", version="1.0.2", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def comms_blackout_middleware(request: Request, call_next):
    client_type = request.headers.get("X-Client-Type", "").lower()
    if client_type == "mobile" and request.url.path.startswith("/api/"):
        conn = get_connection()
        try:
            row = conn.execute(
                "SELECT comms_blackout, state_version, scenario_generation FROM scenario_state WHERE id = 1"
            ).fetchone()
            if row is not None and int(row["comms_blackout"]) == 1:
                return JSONResponse(
                    status_code=503,
                    content={
                        "error": {
                            "code": "COMMS_BLACKOUT",
                            "message": "Simulated communications blackout is active for mobile clients.",
                            "details": {"comms_blackout": True},
                        },
                        "state_version": int(row["state_version"]),
                        "scenario_generation": int(row["scenario_generation"]),
                    },
                )
        finally:
            conn.close()
    return await call_next(request)


@app.exception_handler(CanonicalAPIError)
async def canonical_api_error_handler(request: Request, exc: CanonicalAPIError):
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
    finally:
        conn.close()
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
            },
            "state_version": ver,
            "scenario_generation": gen,
        },
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
    finally:
        conn.close()
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Request validation failed.",
                "details": {"errors": exc.errors()},
            },
            "state_version": ver,
            "scenario_generation": gen,
        },
    )


@app.exception_handler(Exception)
async def internal_error_handler(request: Request, exc: Exception):
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
    finally:
        conn.close()
    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "INTERNAL_ERROR",
                "message": str(exc),
                "details": {},
            },
            "state_version": ver,
            "scenario_generation": gen,
        },
    )


def require_coordinator(
    x_coordinator_token: str | None = Header(default=None, alias="X-Coordinator-Token")
) -> None:
    if not x_coordinator_token or x_coordinator_token != settings.SANCTUARY_COORDINATOR_TOKEN:
        raise CanonicalAPIError(
            403,
            "FORBIDDEN",
            "Valid X-Coordinator-Token header is required for coordinator actions.",
        )


# ---------------------------------------------------------------------------
# 3.1 Health and state
# ---------------------------------------------------------------------------


@app.get("/api/health")
def get_health():
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM scenario_state WHERE id = 1").fetchone()
        ver, gen = int(row["state_version"]), int(row["scenario_generation"])
        return _envelope(
            {
                "status": "ok",
                "database": "ok",
                "model_a_status": registry.model_a_status,
                "model_b_status": registry.model_b_status,
                "simulation_running": bool(row["simulation_running"]),
            },
            ver,
            gen,
        )
    finally:
        conn.close()


@app.get("/api/state")
def get_state(since_version: int | None = Query(default=None, ge=0)):
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        if since_version is not None and since_version >= ver:
            return {"changed": False, "state_version": ver, "scenario_generation": gen}
        return {
            "changed": True,
            "state_version": ver,
            "scenario_generation": gen,
            "data": _build_full_state_data(conn),
        }
    finally:
        conn.close()


@app.get("/api/metrics")
def get_metrics():
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        return _envelope(
            {
                "model_a_status": registry.model_a_status,
                "model_b_status": registry.model_b_status,
                "metrics": registry.metrics,
            },
            ver,
            gen,
        )
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# 3.2 Simulation
# ---------------------------------------------------------------------------


@app.get("/api/simulation")
def get_simulation():
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM scenario_state WHERE id = 1").fetchone()
        ver, gen = int(row["state_version"]), int(row["scenario_generation"])
        cfg = json.loads(row["scenario_config_json"] or "{}")
        thresholds = cfg.get("simulation", {}).get(
            "thresholds", {"safe_max_exclusive": 0.35, "warning_max_exclusive": 0.65}
        )
        hist_rows = conn.execute(
            """
            SELECT * FROM simulation_history
            WHERE scenario_generation = ?
            ORDER BY to_tick DESC, zone_id ASC
            LIMIT 20
            """,
            (gen,),
        ).fetchall()
        return _envelope(
            {
                "simulation_tick": int(row["simulation_tick"]),
                "simulation_running": bool(row["simulation_running"]),
                "tick_interval_ms": int(row["tick_interval_ms"]),
                "thresholds": thresholds,
                "last_tick_at": row["last_tick_at"],
                "recent_history": [dict(h) for h in hist_rows],
            },
            ver,
            gen,
        )
    finally:
        conn.close()


@app.get("/api/simulation/history")
def get_simulation_history(limit: int = Query(default=100, ge=1, le=500)):
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        rows = conn.execute(
            """
            SELECT scenario_generation, from_tick, to_tick, zone_id,
                   hazard_before, hazard_after, predicted_next_status,
                   actual_next_status, p_safe, p_warning, p_dangerous,
                   model_status, created_at
            FROM simulation_history
            WHERE scenario_generation = ?
            ORDER BY to_tick DESC, zone_id ASC
            LIMIT ?
            """,
            (gen, limit),
        ).fetchall()
        return _envelope({"history": [dict(r) for r in rows]}, ver, gen)
    finally:
        conn.close()


@app.post("/api/simulation/control", dependencies=[Depends(require_coordinator)])
async def post_simulation_control(req: SimulationControlRequest, request: Request):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                running_int = 1 if req.action == "start" else 0
                conn.execute(
                    """
                    UPDATE scenario_state
                    SET simulation_running = ?, tick_interval_ms = ?,
                        state_version = ?, updated_at = ?
                    WHERE id = 1
                    """,
                    (running_int, req.tick_interval_ms, new_ver, now),
                )
                tick = int(
                    conn.execute("SELECT simulation_tick FROM scenario_state WHERE id = 1").fetchone()[0]
                )
                _log_event(
                    conn,
                    gen,
                    tick,
                    "simulation_control",
                    "info",
                    f"Simulation {req.action}ed (interval {req.tick_interval_ms} ms).",
                    {"action": req.action, "tick_interval_ms": req.tick_interval_ms},
                )
                resp = _envelope(
                    {
                        "simulation_running": bool(running_int),
                        "tick_interval_ms": req.tick_interval_ms,
                        "simulation_tick": tick,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


@app.post("/api/simulation/step", dependencies=[Depends(require_coordinator)])
async def post_simulation_step(req: SimulationStepRequest, request: Request):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                state_row = conn.execute(
                    "SELECT simulation_running FROM scenario_state WHERE id = 1"
                ).fetchone()
                if int(state_row["simulation_running"]) == 1:
                    raise CanonicalAPIError(
                        409,
                        "STATE_CONFLICT",
                        "Manual step is rejected while simulation_running=true; pause simulation first.",
                    )

                step_res = _execute_simulation_tick(conn, trigger="manual")
                resp = _envelope(
                    {
                        "from_tick": step_res["from_tick"],
                        "to_tick": step_res["to_tick"],
                        "simulation_tick": step_res["to_tick"],
                        "replan_summary": step_res["replan_summary"],
                    },
                    step_res["state_version"],
                    step_res["scenario_generation"],
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=step_res["scenario_generation"],
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 3.3 Scenario / crisis controls & reset
# ---------------------------------------------------------------------------


def _recompute_all_neighbour_averages(conn: sqlite3.Connection) -> None:
    zones = [dict(r) for r in conn.execute("SELECT id, hazard_intensity FROM zones").fetchall()]
    roads = [dict(r) for r in conn.execute("SELECT from_zone_id, to_zone_id FROM roads").fetchall()]
    adj = build_base_adjacency([z["id"] for z in zones], roads)
    haz_map = {z["id"]: float(z["hazard_intensity"]) for z in zones}
    nbr_avg = compute_neighbour_averages(haz_map, adj)
    for zid, avg in nbr_avg.items():
        conn.execute("UPDATE zones SET neighbour_hazard_avg = ? WHERE id = ?", (avg, zid))


@app.post("/api/scenario/apply", dependencies=[Depends(require_coordinator)])
async def post_scenario_apply(req: ScenarioApplyRequest, request: Request):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                now = utc_now_iso()
                state_row = conn.execute("SELECT * FROM scenario_state WHERE id = 1").fetchone()
                ver = int(state_row["state_version"])
                gen = int(state_row["scenario_generation"])
                tick = int(state_row["simulation_tick"])
                p = req.payload
                et = req.event_type
                changed_ids: list[str] = []

                if et == "zone_hazard_set":
                    zid = p.get("zone_id")
                    val = p.get("hazard_intensity")
                    if not zid or val is None or not (0.0 <= float(val) <= 1.0):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid zone_hazard_set payload.")
                    if conn.execute("SELECT 1 FROM zones WHERE id = ?", (zid,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {zid} not found.")
                    conn.execute(
                        "UPDATE zones SET hazard_intensity = ?, updated_at = ? WHERE id = ?",
                        (clamp(float(val)), now, zid),
                    )
                    _recompute_all_neighbour_averages(conn)
                    changed_ids.append(zid)

                elif et == "zone_status_override":
                    zid = p.get("zone_id")
                    ov = p.get("override_status")
                    if not zid or ov not in (None, "safe", "warning", "dangerous"):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid zone_status_override payload.")
                    if conn.execute("SELECT 1 FROM zones WHERE id = ?", (zid,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {zid} not found.")
                    conn.execute(
                        "UPDATE zones SET override_status = ?, updated_at = ? WHERE id = ?",
                        (ov, now, zid),
                    )
                    changed_ids.append(zid)

                elif et == "road_block":
                    rid = p.get("road_id")
                    is_blk = p.get("is_blocked")
                    if not rid or not isinstance(is_blk, bool):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid road_block payload.")
                    if conn.execute("SELECT 1 FROM roads WHERE id = ?", (rid,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Road {rid} not found.")
                    conn.execute(
                        "UPDATE roads SET is_blocked = ?, updated_at = ? WHERE id = ?",
                        (1 if is_blk else 0, now, rid),
                    )
                    changed_ids.append(rid)

                elif et == "shelter_status":
                    sh_id = p.get("shelter_id")
                    op_stat = p.get("operational_status")
                    if not sh_id or op_stat not in ("open", "compromised"):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid shelter_status payload.")
                    if conn.execute("SELECT 1 FROM shelters WHERE id = ?", (sh_id,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Shelter {sh_id} not found.")
                    conn.execute(
                        "UPDATE shelters SET operational_status = ?, updated_at = ? WHERE id = ?",
                        (op_stat, now, sh_id),
                    )
                    changed_ids.append(sh_id)

                elif et == "shelter_capacity":
                    sh_id = p.get("shelter_id")
                    cap = p.get("capacity")
                    if not sh_id or not isinstance(cap, int) or cap < 0:
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid shelter_capacity payload.")
                    if conn.execute("SELECT 1 FROM shelters WHERE id = ?", (sh_id,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Shelter {sh_id} not found.")
                    conn.execute(
                        "UPDATE shelters SET capacity = ?, updated_at = ? WHERE id = ?",
                        (cap, now, sh_id),
                    )
                    changed_ids.append(sh_id)

                elif et == "population_surge":
                    zid = p.get("zone_id")
                    delta = p.get("population_delta")
                    if not zid or not isinstance(delta, int):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid population_surge payload.")
                    z_row = conn.execute("SELECT population FROM zones WHERE id = ?", (zid,)).fetchone()
                    if z_row is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {zid} not found.")
                    new_pop = max(0, int(z_row["population"]) + delta)
                    new_dens = clamp(new_pop / 300.0)
                    conn.execute(
                        "UPDATE zones SET population = ?, population_density = ?, updated_at = ? WHERE id = ?",
                        (new_pop, new_dens, now, zid),
                    )
                    changed_ids.append(zid)

                elif et == "stock_shock":
                    o_type = p.get("owner_type")
                    o_id = p.get("owner_id")
                    r_type = p.get("resource_type")
                    q_delta = p.get("quantity_delta")
                    if (
                        o_type not in ("shelter", "depot")
                        or not o_id
                        or r_type not in ("food", "energy", "medical")
                        or not isinstance(q_delta, int)
                    ):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid stock_shock payload.")
                    table = "shelters" if o_type == "shelter" else "depots"
                    col = f"{r_type}_stock"
                    row = conn.execute(f"SELECT {col} FROM {table} WHERE id = ?", (o_id,)).fetchone()
                    if row is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"{o_type} {o_id} not found.")
                    new_qty = max(0, int(row[col]) + q_delta)
                    conn.execute(
                        f"UPDATE {table} SET {col} = ?, updated_at = ? WHERE id = ?",
                        (new_qty, now, o_id),
                    )
                    conn.execute(
                        """
                        INSERT INTO resource_events
                        (id, scenario_generation, owner_type, owner_id, resource_type, quantity_delta, reason, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, 'Scenario stock_shock', ?)
                        """,
                        (f"RE-{uuid.uuid4().hex[:8]}", gen, o_type, o_id, r_type, new_qty - int(row[col]), now),
                    )
                    changed_ids.append(o_id)

                elif et == "comms_blackout":
                    enabled = p.get("enabled")
                    if not isinstance(enabled, bool):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid comms_blackout payload.")
                    conn.execute(
                        "UPDATE scenario_state SET comms_blackout = ?, updated_at = ? WHERE id = 1",
                        (1 if enabled else 0, now),
                    )

                elif et == "mitigation_set":
                    zid = p.get("zone_id")
                    mit = p.get("mitigation_level")
                    if not zid or mit is None or not (0.0 <= float(mit) <= 1.0):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid mitigation_set payload.")
                    if conn.execute("SELECT 1 FROM zones WHERE id = ?", (zid,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {zid} not found.")
                    conn.execute(
                        "UPDATE zones SET mitigation_level = ?, updated_at = ? WHERE id = ?",
                        (clamp(float(mit)), now, zid),
                    )
                    changed_ids.append(zid)

                elif et == "add_hazard_type":
                    zid = p.get("zone_id")
                    extra = p.get("extra_hazard_intensity")
                    t_name = p.get("type_name")
                    if not zid or not t_name or extra is None or not (0.0 <= float(extra) <= 1.0):
                        raise CanonicalAPIError(422, "VALIDATION_ERROR", "Invalid add_hazard_type payload.")
                    if conn.execute("SELECT 1 FROM zones WHERE id = ?", (zid,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {zid} not found.")
                    conn.execute(
                        "UPDATE zones SET extra_hazard_intensity = ?, updated_at = ? WHERE id = ?",
                        (clamp(float(extra)), now, zid),
                    )
                    changed_ids.append(zid)

                new_ver = ver + 1
                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                replan_summary = replan_all(conn, reason=f"scenario_{et}", changed_ids=changed_ids)
                _log_event(
                    conn,
                    gen,
                    tick,
                    f"scenario_{et}",
                    "warning",
                    f"Applied scenario event {et}.",
                    p,
                )
                resp = _envelope(
                    {
                        "event_type": et,
                        "applied": True,
                        "replan_summary": replan_summary,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


@app.post("/api/demo/reset", dependencies=[Depends(require_coordinator)])
async def post_demo_reset(req: DemoResetRequest, request: Request):
    if not req.confirm:
        raise CanonicalAPIError(422, "VALIDATION_ERROR", "confirm=true is required to reset demo.")
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                new_ver, new_gen = reset_world(conn)
                resp = _envelope(
                    {
                        "reset": True,
                        "simulation_tick": 0,
                        "simulation_running": False,
                        "comms_blackout": False,
                    },
                    new_ver,
                    new_gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=new_gen,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 3.4 Zones and risk overrides
# ---------------------------------------------------------------------------


@app.get("/api/zones")
def get_zones():
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        return _envelope({"zones": _fetch_zones_serialized(conn)}, ver, gen)
    finally:
        conn.close()


@app.patch("/api/zones/{zone_id}/override", dependencies=[Depends(require_coordinator)])
async def patch_zone_override(zone_id: str, req: ZoneOverrideRequest, request: Request):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                if conn.execute("SELECT 1 FROM zones WHERE id = ?", (zone_id,)).fetchone() is None:
                    raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {zone_id} not found.")

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                conn.execute(
                    "UPDATE zones SET override_status = ?, updated_at = ? WHERE id = ?",
                    (req.override_status, now, zone_id),
                )
                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                replan_summary = replan_all(conn, reason="zone_override", changed_ids=[zone_id])
                tick = int(
                    conn.execute("SELECT simulation_tick FROM scenario_state WHERE id = 1").fetchone()[0]
                )
                _log_event(
                    conn,
                    gen,
                    tick,
                    "zone_override",
                    "warning",
                    f"Zone {zone_id} override set to {req.override_status}.",
                    {"zone_id": zone_id, "override_status": req.override_status, "reason": req.reason},
                )
                zone_row = conn.execute("SELECT * FROM zones WHERE id = ?", (zone_id,)).fetchone()
                cfg = json.loads(
                    conn.execute("SELECT scenario_config_json FROM scenario_state WHERE id = 1").fetchone()[0]
                    or "{}"
                )
                resp = _envelope(
                    {
                        "zone": _serialize_zone(zone_row, cfg.get("simulation", {}).get("thresholds")),
                        "replan_summary": replan_summary,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 3.5 SOS and triage
# ---------------------------------------------------------------------------


@app.post("/api/sos", status_code=201)
async def post_sos(req: SOSCreateRequest, request: Request):
    body_dict = req.model_dump()
    client_type = request.headers.get("X-Client-Type", "").lower()
    source = "mobile" if client_type == "mobile" else "web"

    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=None,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                if conn.execute("SELECT 1 FROM zones WHERE id = ?", (req.zone_id,)).fetchone() is None:
                    raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {req.zone_id} not found.")

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                sos_id = f"SOS-{uuid.uuid4().hex[:8]}"

                conn.execute(
                    """
                    INSERT INTO sos_reports
                    (id, client_id, idempotency_key, scenario_generation, zone_id, group_size,
                     injury_level, mobility_limit, supply_need, note, source,
                     predicted_priority, triage_score, triage_confidence, needs_manual_review,
                     manual_priority, manual_priority_reason, effective_priority, status,
                     created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'routine', 0.0, 0.0, 0, NULL, NULL, 'routine', 'open', ?, ?)
                    """,
                    (
                        sos_id,
                        req.client_id,
                        req.idempotency_key,
                        gen,
                        req.zone_id,
                        req.group_size,
                        req.injury_level,
                        req.mobility_limit,
                        req.supply_need,
                        req.note,
                        source,
                        now,
                        now,
                    ),
                )
                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                replan_all(conn, reason="sos_created", changed_ids=[sos_id])

                sos_row = conn.execute("SELECT * FROM sos_reports WHERE id = ?", (sos_id,)).fetchone()
                asg_row = conn.execute("SELECT * FROM assignments WHERE sos_id = ?", (sos_id,)).fetchone()

                resp = _envelope(
                    {
                        "sos": _serialize_sos(sos_row),
                        "assignment": _serialize_assignment(asg_row) if asg_row else None,
                        "idempotent_replay": False,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    response_status=201,
                    response_payload=resp,
                )
                return JSONResponse(status_code=201, content=resp)
        finally:
            conn.close()


@app.get("/api/sos")
def get_sos(status: str | None = Query(default=None)):
    if status is not None and status not in (
        "open",
        "assigned",
        "en_route",
        "resolved",
        "unroutable",
        "cancelled",
    ):
        raise CanonicalAPIError(422, "VALIDATION_ERROR", f"Invalid SOS status filter: {status}")
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        return _envelope({"sos_reports": _fetch_sos_serialized(conn, status)}, ver, gen)
    finally:
        conn.close()


@app.patch("/api/sos/{sos_id}/override", dependencies=[Depends(require_coordinator)])
async def patch_sos_override(sos_id: str, req: SOSOverrideRequest, request: Request):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                sos_row = conn.execute("SELECT * FROM sos_reports WHERE id = ?", (sos_id,)).fetchone()
                if sos_row is None:
                    raise CanonicalAPIError(404, "NOT_FOUND", f"SOS {sos_id} not found.")

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                new_effective = (
                    req.manual_priority
                    if req.manual_priority is not None
                    else sos_row["predicted_priority"]
                )
                conn.execute(
                    """
                    UPDATE sos_reports
                    SET manual_priority = ?, manual_priority_reason = ?,
                        effective_priority = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (req.manual_priority, req.reason, new_effective, now, sos_id),
                )
                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                replan_summary = replan_all(conn, reason="sos_priority_override", changed_ids=[sos_id])
                updated_sos = conn.execute("SELECT * FROM sos_reports WHERE id = ?", (sos_id,)).fetchone()
                resp = _envelope(
                    {
                        "sos": _serialize_sos(updated_sos),
                        "replan_summary": replan_summary,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 3.6 Routing and assignments
# ---------------------------------------------------------------------------


@app.post("/api/routes/plan")
def post_routes_plan(req: RoutePlanRequest):
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        state_row = conn.execute("SELECT scenario_config_json FROM scenario_state WHERE id = 1").fetchone()
        cfg = json.loads(state_row["scenario_config_json"] or "{}") if state_row else {}
        thresholds = cfg.get("simulation", {}).get("thresholds")
        routing_cfg = cfg.get("routing", {})

        zones = [dict(r) for r in conn.execute("SELECT * FROM zones ORDER BY id ASC").fetchall()]
        for z in zones:
            z["current_status"] = derive_zone_status(float(z["hazard_intensity"]), thresholds)
            z["effective_status"] = derive_effective_status(
                float(z["hazard_intensity"]), z["override_status"], thresholds
            )
        zones_by_id = {z["id"]: z for z in zones}
        if req.zone_id not in zones_by_id:
            raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {req.zone_id} not found.")

        roads = [dict(r) for r in conn.execute("SELECT * FROM roads ORDER BY id ASC").fetchall()]
        shelters = [
            dict(r)
            for r in conn.execute(
                """
                SELECT s.*, scs.available_capacity
                FROM shelters s
                JOIN shelter_capacity_summary scs ON scs.shelter_id = s.id
                ORDER BY s.id ASC
                """
            ).fetchall()
        ]
        ledger = {sh["id"]: int(sh["available_capacity"]) for sh in shelters}

        route_res = find_best_route(
            origin_zone_id=req.zone_id,
            group_size=req.group_size,
            zones_by_id=zones_by_id,
            roads=roads,
            shelters=shelters,
            ledger_capacity_by_shelter=ledger,
            preferred_shelter_id=req.preferred_shelter_id,
            routing_cfg=routing_cfg,
        )
        if route_res is None:
            raise CanonicalAPIError(
                409,
                "NO_FEASIBLE_ROUTE",
                f"No feasible evacuation route found from {req.zone_id} for group size {req.group_size}.",
                {"zone_id": req.zone_id, "group_size": req.group_size},
            )
        return _envelope(route_res, ver, gen)
    finally:
        conn.close()


@app.get("/api/assignments")
def get_assignments():
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        rows = conn.execute("SELECT * FROM assignments ORDER BY created_at ASC, id ASC").fetchall()
        return _envelope({"assignments": [_serialize_assignment(r) for r in rows]}, ver, gen)
    finally:
        conn.close()


@app.patch("/api/assignments/{assignment_id}")
async def patch_assignment(assignment_id: str, req: AssignmentUpdateRequest, request: Request):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                asg = conn.execute(
                    "SELECT * FROM assignments WHERE id = ?", (assignment_id,)
                ).fetchone()
                if asg is None:
                    raise CanonicalAPIError(404, "NOT_FOUND", f"Assignment {assignment_id} not found.")

                curr_status = asg["status"]
                target_status = req.status
                allowed = {
                    "assigned": {"en_route", "cancelled"},
                    "en_route": {"arrived", "cancelled"},
                }
                if curr_status not in allowed or target_status not in allowed[curr_status]:
                    raise CanonicalAPIError(
                        409,
                        "STATE_CONFLICT",
                        f"Invalid assignment transition {curr_status} -> {target_status}.",
                        {"current_status": curr_status, "target_status": target_status},
                    )

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1

                if target_status == "en_route":
                    conn.execute(
                        """
                        UPDATE assignments
                        SET status = 'en_route', responder_id = COALESCE(?, responder_id), updated_at = ?
                        WHERE id = ?
                        """,
                        (req.responder_id, now, assignment_id),
                    )
                    conn.execute(
                        "UPDATE sos_reports SET status = 'en_route', updated_at = ? WHERE id = ?",
                        (now, asg["sos_id"]),
                    )
                elif target_status == "arrived":
                    if asg["shelter_id"] is None:
                        raise CanonicalAPIError(409, "STATE_CONFLICT", "Cannot arrive without a shelter.")
                    conn.execute(
                        """
                        UPDATE shelters
                        SET occupancy = occupancy + ?, updated_at = ?
                        WHERE id = ?
                        """,
                        (int(asg["group_size"]), now, asg["shelter_id"]),
                    )
                    conn.execute(
                        """
                        UPDATE assignments
                        SET status = 'arrived', responder_id = COALESCE(?, responder_id), updated_at = ?
                        WHERE id = ?
                        """,
                        (req.responder_id, now, assignment_id),
                    )
                    conn.execute(
                        "UPDATE sos_reports SET status = 'resolved', updated_at = ? WHERE id = ?",
                        (now, asg["sos_id"]),
                    )
                elif target_status == "cancelled":
                    conn.execute(
                        """
                        UPDATE assignments
                        SET status = 'cancelled', updated_at = ?
                        WHERE id = ?
                        """,
                        (now, assignment_id),
                    )
                    conn.execute(
                        "UPDATE sos_reports SET status = 'cancelled', updated_at = ? WHERE id = ?",
                        (now, asg["sos_id"]),
                    )

                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                if target_status == "cancelled":
                    replan_all(conn, reason="assignment_cancelled", changed_ids=[assignment_id])

                updated_asg = conn.execute(
                    "SELECT * FROM assignments WHERE id = ?", (assignment_id,)
                ).fetchone()
                shelter_summary = None
                if updated_asg["shelter_id"] is not None:
                    sh_row = conn.execute(
                        """
                        SELECT s.*, scs.reserved_capacity, scs.available_capacity,
                               scs.over_capacity_commitment, scs.derived_status
                        FROM shelters s
                        JOIN shelter_capacity_summary scs ON scs.shelter_id = s.id
                        WHERE s.id = ?
                        """,
                        (updated_asg["shelter_id"],),
                    ).fetchone()
                    if sh_row:
                        shelter_summary = _serialize_shelter(sh_row)

                resp = _envelope(
                    {
                        "assignment": _serialize_assignment(updated_asg),
                        "shelter": shelter_summary,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 3.7 Hazard reports
# ---------------------------------------------------------------------------


@app.post("/api/reports/hazard", status_code=201)
async def post_hazard_report(req: HazardReportCreateRequest, request: Request):
    body_dict = req.model_dump()
    client_type = request.headers.get("X-Client-Type", "").lower()
    source = "mobile" if client_type == "mobile" else "web"

    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=None,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                if conn.execute("SELECT 1 FROM zones WHERE id = ?", (req.zone_id,)).fetchone() is None:
                    raise CanonicalAPIError(404, "NOT_FOUND", f"Zone {req.zone_id} not found.")
                if req.road_id is not None:
                    if conn.execute("SELECT 1 FROM roads WHERE id = ?", (req.road_id,)).fetchone() is None:
                        raise CanonicalAPIError(404, "NOT_FOUND", f"Road {req.road_id} not found.")

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                hr_id = f"HR-{uuid.uuid4().hex[:8]}"
                conn.execute(
                    """
                    INSERT INTO hazard_reports
                    (id, client_id, idempotency_key, scenario_generation, zone_id, road_id,
                     hazard_type, severity, note, source, review_status, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
                    """,
                    (
                        hr_id,
                        req.client_id,
                        req.idempotency_key,
                        gen,
                        req.zone_id,
                        req.road_id,
                        req.hazard_type,
                        req.severity,
                        req.note,
                        source,
                        now,
                    ),
                )
                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                hr_row = conn.execute("SELECT * FROM hazard_reports WHERE id = ?", (hr_id,)).fetchone()
                resp = _envelope({"report": _serialize_hazard_report(hr_row)}, new_ver, gen)
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    response_status=201,
                    response_payload=resp,
                )
                return JSONResponse(status_code=201, content=resp)
        finally:
            conn.close()


@app.patch("/api/reports/hazard/{report_id}", dependencies=[Depends(require_coordinator)])
async def patch_hazard_report(report_id: str, req: HazardReportReviewRequest, request: Request):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                hr = conn.execute(
                    "SELECT * FROM hazard_reports WHERE id = ?", (report_id,)
                ).fetchone()
                if hr is None:
                    raise CanonicalAPIError(404, "NOT_FOUND", f"Hazard report {report_id} not found.")

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                conn.execute(
                    """
                    UPDATE hazard_reports
                    SET review_status = ?, reviewed_at = ?, reviewed_by = ?
                    WHERE id = ?
                    """,
                    (req.review_status, now, req.client_id, report_id),
                )

                replan_summary = None
                if req.review_status == "approved":
                    z_row = conn.execute(
                        "SELECT extra_hazard_intensity FROM zones WHERE id = ?", (hr["zone_id"],)
                    ).fetchone()
                    new_extra = max(
                        float(z_row["extra_hazard_intensity"]),
                        float(hr["severity"]) / 5.0,
                    )
                    conn.execute(
                        "UPDATE zones SET extra_hazard_intensity = ?, updated_at = ? WHERE id = ?",
                        (clamp(new_extra), now, hr["zone_id"]),
                    )
                    tick = int(
                        conn.execute("SELECT simulation_tick FROM scenario_state WHERE id = 1").fetchone()[0]
                    )
                    _log_event(
                        conn,
                        gen,
                        tick,
                        "hazard_report_approved",
                        "warning",
                        f"Approved hazard report {report_id} on {hr['zone_id']} (extra_hazard={new_extra:.2f}).",
                        {"report_id": report_id, "zone_id": hr["zone_id"], "severity": hr["severity"]},
                    )
                    replan_summary = replan_all(conn, reason="hazard_report_approved", changed_ids=[hr["zone_id"]])

                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                updated_hr = conn.execute(
                    "SELECT * FROM hazard_reports WHERE id = ?", (report_id,)
                ).fetchone()
                resp = _envelope(
                    {
                        "report": _serialize_hazard_report(updated_hr),
                        "replan_summary": replan_summary,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# 3.8 Shelters and resources
# ---------------------------------------------------------------------------


@app.get("/api/shelters")
def get_shelters():
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        return _envelope({"shelters": _fetch_shelters_serialized(conn)}, ver, gen)
    finally:
        conn.close()


@app.get("/api/depots")
def get_depots():
    conn = get_connection()
    try:
        ver, gen = _get_state_meta(conn)
        rows = conn.execute("SELECT * FROM depots ORDER BY id ASC").fetchall()
        return _envelope({"depots": [dict(r) for r in rows]}, ver, gen)
    finally:
        conn.close()


@app.patch("/api/shelters/{shelter_id}/occupancy")
async def patch_shelter_occupancy(
    shelter_id: str, req: ShelterOccupancyRequest, request: Request
):
    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                sh = conn.execute("SELECT * FROM shelters WHERE id = ?", (shelter_id,)).fetchone()
                if sh is None:
                    raise CanonicalAPIError(404, "NOT_FOUND", f"Shelter {shelter_id} not found.")

                new_occ = int(sh["occupancy"]) + req.occupancy_delta
                if new_occ < 0:
                    raise CanonicalAPIError(
                        422,
                        "VALIDATION_ERROR",
                        "Resulting shelter occupancy cannot be negative.",
                        {"current_occupancy": int(sh["occupancy"]), "delta": req.occupancy_delta},
                    )

                now = utc_now_iso()
                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                conn.execute(
                    "UPDATE shelters SET occupancy = ?, updated_at = ? WHERE id = ?",
                    (new_occ, now, shelter_id),
                )
                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                replan_summary = replan_all(
                    conn, reason="shelter_occupancy_correction", changed_ids=[shelter_id]
                )
                updated_sh = conn.execute(
                    """
                    SELECT s.*, scs.reserved_capacity, scs.available_capacity,
                           scs.over_capacity_commitment, scs.derived_status
                    FROM shelters s
                    JOIN shelter_capacity_summary scs ON scs.shelter_id = s.id
                    WHERE s.id = ?
                    """,
                    (shelter_id,),
                ).fetchone()
                resp = _envelope(
                    {
                        "shelter": _serialize_shelter(updated_sh),
                        "replan_summary": replan_summary,
                    },
                    new_ver,
                    gen,
                )
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="PATCH",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()


@app.post("/api/resources/allocate", dependencies=[Depends(require_coordinator)])
async def post_resources_allocate(req: ResourceAllocateRequest, request: Request):
    if not req.commit:
        conn = get_connection()
        try:
            ver, gen = _get_state_meta(conn)
            cfg = json.loads(
                conn.execute("SELECT scenario_config_json FROM scenario_state WHERE id = 1").fetchone()[0]
                or "{}"
            )
            plan = compute_allocation_plan(conn, cfg)
            return _envelope({"committed": False, **plan}, ver, gen)
        finally:
            conn.close()

    if (
        req.expected_state_version is None
        or req.scenario_generation is None
        or not req.client_id
        or not req.idempotency_key
    ):
        raise CanonicalAPIError(
            422,
            "VALIDATION_ERROR",
            "commit=true requires expected_state_version, scenario_generation, client_id, and idempotency_key.",
        )

    body_dict = req.model_dump()
    async with sim_lock:
        conn = get_connection()
        try:
            with begin_immediate(conn):
                replay = check_idempotency_and_concurrency(
                    conn,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    request_generation=req.scenario_generation,
                    expected_state_version=req.expected_state_version,
                )
                if replay is not None:
                    status, payload = format_replay_response(*replay)
                    return JSONResponse(status_code=status, content=payload)

                ver, gen = _get_state_meta(conn)
                new_ver = ver + 1
                now = utc_now_iso()
                cfg = json.loads(
                    conn.execute("SELECT scenario_config_json FROM scenario_state WHERE id = 1").fetchone()[0]
                    or "{}"
                )
                plan = compute_allocation_plan(conn, cfg)
                run_id = commit_allocation_plan(conn, plan, gen, new_ver)
                conn.execute(
                    "UPDATE scenario_state SET state_version = ?, updated_at = ? WHERE id = 1",
                    (new_ver, now),
                )
                resp = _envelope({"committed": True, "allocation_run_id": run_id, **plan}, new_ver, gen)
                store_idempotency_result(
                    conn,
                    client_id=req.client_id,
                    idempotency_key=req.idempotency_key,
                    scenario_generation=gen,
                    method="POST",
                    path=request.url.path,
                    body=body_dict,
                    response_status=200,
                    response_payload=resp,
                )
                return resp
        finally:
            conn.close()
