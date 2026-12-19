"""Scenario seeding and reset service (v1.0.2)."""
from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

from app.config import SCENARIO_PATH
from app.db import utc_now_iso
from app.ml.inference import registry
from app.services.replanner import replan_all
from app.services.simulation import derive_zone_status


def load_scenario_json() -> dict[str, Any]:
    """Load canonical shared/scenario.json."""
    return json.loads(SCENARIO_PATH.read_text(encoding="utf-8"))


def _populate_world_tables(
    conn: sqlite3.Connection, scenario: dict[str, Any], scenario_generation: int
) -> None:
    """Insert zones, roads, shelters, depots, and initial_sos from scenario.json."""
    now = utc_now_iso()
    thresholds = scenario.get("simulation", {}).get("thresholds")

    for z in scenario["zones"]:
        current_status = derive_zone_status(float(z["hazard_intensity"]), thresholds)
        conn.execute(
            """
            INSERT INTO zones
            (id, name, x, y, population, population_density, hazard_intensity,
             source_intensity, neighbour_hazard_avg, hazard_trend, structural_stability,
             disruption_level, mitigation_level, extra_hazard_intensity, override_status,
             predicted_next_status, p_safe, p_warning, p_dangerous, risk_confidence, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
            """,
            (
                z["id"],
                z["name"],
                float(z["x"]),
                float(z["y"]),
                int(z["population"]),
                float(z["population_density"]),
                float(z["hazard_intensity"]),
                float(z["source_intensity"]),
                float(z["neighbour_hazard_avg"]),
                float(z["hazard_trend"]),
                float(z["structural_stability"]),
                float(z["disruption_level"]),
                float(z["mitigation_level"]),
                float(z["extra_hazard_intensity"]),
                current_status,
                1.0 if current_status == "safe" else 0.0,
                1.0 if current_status == "warning" else 0.0,
                1.0 if current_status == "dangerous" else 0.0,
                0.0,
                now,
            ),
        )

    for r in scenario["roads"]:
        conn.execute(
            """
            INSERT INTO roads (id, from_zone_id, to_zone_id, distance_units, is_blocked, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                r["id"],
                r["from_zone_id"],
                r["to_zone_id"],
                float(r["distance_units"]),
                1 if r["is_blocked"] else 0,
                now,
            ),
        )

    for sh in scenario["shelters"]:
        conn.execute(
            """
            INSERT INTO shelters
            (id, name, zone_id, capacity, occupancy, operational_status,
             food_stock, energy_stock, medical_stock, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                sh["id"],
                sh["name"],
                sh["zone_id"],
                int(sh["capacity"]),
                int(sh["occupancy"]),
                sh["operational_status"],
                int(sh["food_stock"]),
                int(sh["energy_stock"]),
                int(sh["medical_stock"]),
                now,
            ),
        )

    for d in scenario["depots"]:
        conn.execute(
            """
            INSERT INTO depots (id, name, food_stock, energy_stock, medical_stock, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                d["id"],
                d["name"],
                int(d["food_stock"]),
                int(d["energy_stock"]),
                int(d["medical_stock"]),
                now,
            ),
        )

    # Create initial_sos through normal SOS persistence + replan_all()
    for idx, item in enumerate(scenario.get("initial_sos", []), start=1):
        sos_id = f"SOS-{idx:04d}"
        conn.execute(
            """
            INSERT INTO sos_reports
            (id, client_id, idempotency_key, scenario_generation, zone_id, group_size,
             injury_level, mobility_limit, supply_need, note, source,
             predicted_priority, triage_score, triage_confidence, needs_manual_review,
             manual_priority, manual_priority_reason, effective_priority, status,
             created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed', 'routine', 0.0, 0.0, 0, NULL, NULL, 'routine', 'open', ?, ?)
            """,
            (
                sos_id,
                item["client_id"],
                item["idempotency_key"],
                scenario_generation,
                item["zone_id"],
                int(item["group_size"]),
                int(item["injury_level"]),
                int(item["mobility_limit"]),
                item["supply_need"],
                item["note"],
                now,
                now,
            ),
        )

    replan_all(conn, reason="initial_seed", changed_ids=[])


def ensure_seeded(conn: sqlite3.Connection) -> None:
    """Seed the database on first startup if scenario_state is empty."""
    row = conn.execute("SELECT id FROM scenario_state WHERE id = 1").fetchone()
    if row is not None:
        return

    scenario = load_scenario_json()
    now = utc_now_iso()
    tick_interval_ms = int(scenario.get("simulation", {}).get("tick_interval_ms", 5000))
    comms_blackout = 1 if scenario.get("initial_event_flags", {}).get("comms_blackout") else 0

    conn.execute(
        """
        INSERT INTO scenario_state
        (id, scenario_id, scenario_generation, state_version, simulation_tick,
         simulation_running, tick_interval_ms, comms_blackout, model_a_status,
         model_b_status, scenario_config_json, last_tick_at, last_reset_at, updated_at)
        VALUES (1, ?, 1, 1, 0, 0, ?, ?, ?, ?, ?, NULL, ?, ?)
        """,
        (
            scenario["scenario_id"],
            tick_interval_ms,
            comms_blackout,
            registry.model_a_status,
            registry.model_b_status,
            json.dumps(scenario),
            now,
            now,
        ),
    )
    _populate_world_tables(conn, scenario, scenario_generation=1)


def reset_world(conn: sqlite3.Connection) -> tuple[int, int]:
    """Reset the world to shared/scenario.json inside the caller's BEGIN IMMEDIATE transaction.

    - Pauses simulation, clears comms_blackout, resets simulation_tick=0
    - Increments scenario_generation by 1 and state_version by 1 (never resets state_version)
    - Clears transient tables in FK-safe order and re-seeds world + initial_sos
    Returns (new_state_version, new_scenario_generation).
    """
    scenario = load_scenario_json()
    now = utc_now_iso()
    state_row = conn.execute("SELECT * FROM scenario_state WHERE id = 1").fetchone()
    if state_row is None:
        raise RuntimeError("scenario_state not initialized")

    new_gen = int(state_row["scenario_generation"]) + 1
    new_ver = int(state_row["state_version"]) + 1
    tick_interval_ms = int(scenario.get("simulation", {}).get("tick_interval_ms", 5000))
    comms_blackout = 1 if scenario.get("initial_event_flags", {}).get("comms_blackout") else 0

    # FK-safe deletion order
    conn.execute("DELETE FROM assignments")
    conn.execute("DELETE FROM sos_reports")
    conn.execute("DELETE FROM hazard_reports")
    conn.execute("DELETE FROM simulation_history")
    conn.execute("DELETE FROM resource_events")
    conn.execute("DELETE FROM allocation_runs")
    conn.execute("DELETE FROM event_log")
    conn.execute("DELETE FROM shelters")
    conn.execute("DELETE FROM depots")
    conn.execute("DELETE FROM roads")
    conn.execute("DELETE FROM zones")

    conn.execute(
        """
        UPDATE scenario_state
        SET scenario_id = ?, scenario_generation = ?, state_version = ?,
            simulation_tick = 0, simulation_running = 0, tick_interval_ms = ?,
            comms_blackout = ?, model_a_status = ?, model_b_status = ?,
            scenario_config_json = ?, last_tick_at = NULL, last_reset_at = ?, updated_at = ?
        WHERE id = 1
        """,
        (
            scenario["scenario_id"],
            new_gen,
            new_ver,
            tick_interval_ms,
            comms_blackout,
            registry.model_a_status,
            registry.model_b_status,
            json.dumps(scenario),
            now,
            now,
        ),
    )

    _populate_world_tables(conn, scenario, scenario_generation=new_gen)

    conn.execute(
        """
        INSERT INTO event_log
        (id, scenario_generation, simulation_tick, event_type, severity, message, payload_json, created_at)
        VALUES (?, ?, 0, 'demo_reset', 'info', 'Scenario reset to canonical seed.', ?, ?)
        """,
        (f"EV-{uuid.uuid4().hex[:8]}", new_gen, json.dumps({"scenario_generation": new_gen}), now),
    )
    return new_ver, new_gen
