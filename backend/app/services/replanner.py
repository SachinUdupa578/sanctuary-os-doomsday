"""Central capacity-aware replanning cascade (v1.0.2)."""
from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

from app.db import utc_now_iso
from app.ml.inference import registry
from app.services.router import find_best_route, is_existing_route_feasible
from app.services.simulation import derive_effective_status, derive_zone_status


PRIORITY_RANK = {"immediate": 3, "urgent": 2, "routine": 1}


def _log_event(
    conn: sqlite3.Connection,
    scenario_generation: int,
    simulation_tick: int,
    event_type: str,
    severity: str,
    message: str,
    payload: dict[str, Any] | None = None,
) -> str:
    ev_id = f"EV-{uuid.uuid4().hex[:8]}"
    conn.execute(
        """
        INSERT INTO event_log
        (id, scenario_generation, simulation_tick, event_type, severity, message, payload_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ev_id,
            scenario_generation,
            simulation_tick,
            event_type,
            severity,
            message,
            json.dumps(payload or {}),
            utc_now_iso(),
        ),
    )
    return ev_id


def replan_all(
    conn: sqlite3.Connection,
    reason: str,
    changed_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Execute the canonical 12-step replanning cascade inside the caller's BEGIN IMMEDIATE transaction."""
    now = utc_now_iso()
    state_row = conn.execute("SELECT * FROM scenario_state WHERE id = 1").fetchone()
    if state_row is None:
        raise RuntimeError("scenario_state not initialized")

    scenario_generation = int(state_row["scenario_generation"])
    simulation_tick = int(state_row["simulation_tick"])
    scenario_config = json.loads(state_row["scenario_config_json"] or "{}")
    thresholds = scenario_config.get("simulation", {}).get("thresholds")
    routing_cfg = scenario_config.get("routing", {})
    sticky_factor = float(routing_cfg.get("sticky_factor", 0.75))

    # 1. Snapshot zones, roads, shelters, active SOS, assignments
    zone_rows = conn.execute("SELECT * FROM zones ORDER BY id ASC").fetchall()
    road_rows = conn.execute("SELECT * FROM roads ORDER BY id ASC").fetchall()
    shelter_rows = conn.execute("SELECT * FROM shelters ORDER BY id ASC").fetchall()
    sos_rows = conn.execute(
        "SELECT * FROM sos_reports WHERE status IN ('open','assigned','en_route','unroutable')"
    ).fetchall()
    asg_rows = conn.execute(
        "SELECT * FROM assignments WHERE status IN ('assigned','en_route','no_route')"
    ).fetchall()

    zones = [dict(r) for r in zone_rows]
    roads = [dict(r) for r in road_rows]
    shelters = [dict(r) for r in shelter_rows]
    roads_by_id = {r["id"]: r for r in roads}
    shelters_by_id = {s["id"]: s for s in shelters}
    asg_by_sos_id = {a["sos_id"]: dict(a) for a in asg_rows}

    # 2 & 3. Derive current_status / effective_status & run Model A
    model_a_status_used = "active" if registry.model_a_status == "active" else "fallback"
    for z in zones:
        z["current_status"] = derive_zone_status(float(z["hazard_intensity"]), thresholds)
        z["effective_status"] = derive_effective_status(
            float(z["hazard_intensity"]), z["override_status"], thresholds
        )
        pred = registry.predict_zone_risk(z, thresholds)
        if pred["model_status"] == "fallback":
            model_a_status_used = "fallback"
        z["predicted_next_status"] = pred["predicted_next_status"]
        z["p_safe"] = pred["p_safe"]
        z["p_warning"] = pred["p_warning"]
        z["p_dangerous"] = pred["p_dangerous"]
        z["risk_confidence"] = pred["risk_confidence"]

        conn.execute(
            """
            UPDATE zones
            SET predicted_next_status = ?, p_safe = ?, p_warning = ?, p_dangerous = ?,
                risk_confidence = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                z["predicted_next_status"],
                z["p_safe"],
                z["p_warning"],
                z["p_dangerous"],
                z["risk_confidence"],
                now,
                z["id"],
            ),
        )

    zones_by_id = {z["id"]: z for z in zones}

    # 4. Recompute Model B triage for active SOS; monotonic escalation only
    model_b_status_used = "active" if registry.model_b_status == "active" else "fallback"
    escalated_priorities: list[dict[str, Any]] = []
    active_sos_list: list[dict[str, Any]] = []

    for s_row in sos_rows:
        s = dict(s_row)
        triage = registry.predict_sos_triage(s, zones, roads)
        if triage["model_status"] == "fallback":
            model_b_status_used = "fallback"

        old_eff = s["effective_priority"]
        new_pred = triage["predicted_priority"]
        manual_prio = s["manual_priority"]

        # Base candidate considers manual override if set, else predicted
        candidate = manual_prio if manual_prio is not None else new_pred
        # Never auto-downgrade an already active priority; hazard worsening can escalate above it
        if PRIORITY_RANK[new_pred] > PRIORITY_RANK[old_eff]:
            new_eff = new_pred
        elif PRIORITY_RANK[candidate] > PRIORITY_RANK[old_eff]:
            new_eff = candidate
        else:
            new_eff = old_eff

        if new_eff != old_eff:
            escalated_priorities.append(
                {"sos_id": s["id"], "from": old_eff, "to": new_eff}
            )

        s["predicted_priority"] = new_pred
        s["triage_score"] = triage["triage_score"]
        s["triage_confidence"] = triage["triage_confidence"]
        s["needs_manual_review"] = 1 if triage["needs_manual_review"] else 0
        s["effective_priority"] = new_eff

        conn.execute(
            """
            UPDATE sos_reports
            SET predicted_priority = ?, triage_score = ?, triage_confidence = ?,
                needs_manual_review = ?, effective_priority = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                s["predicted_priority"],
                s["triage_score"],
                s["triage_confidence"],
                s["needs_manual_review"],
                s["effective_priority"],
                now,
                s["id"],
            ),
        )
        active_sos_list.append(s)

    # Update model statuses on scenario_state
    conn.execute(
        "UPDATE scenario_state SET model_a_status = ?, model_b_status = ? WHERE id = 1",
        (model_a_status_used, model_b_status_used),
    )

    # 5 & 6. Build in-memory shelter ledger from capacity - occupancy
    ledger: dict[str, int] = {
        sh["id"]: int(sh["capacity"]) - int(sh["occupancy"]) for sh in shelters
    }

    alert_ids: list[str] = []
    changed_routes: list[dict[str, Any]] = []
    no_route_items: list[str] = []

    en_route_sos = [s for s in active_sos_list if s["status"] == "en_route"]
    other_sos = [s for s in active_sos_list if s["status"] != "en_route"]

    # Sort both lists canonically
    def _sos_sort_key(s: dict[str, Any]) -> tuple[int, str, str]:
        return (-PRIORITY_RANK[s["effective_priority"]], s["created_at"], s["id"])

    en_route_sos.sort(key=_sos_sort_key)
    other_sos.sort(key=_sos_sort_key)

    invalid_en_route_sos: list[dict[str, Any]] = []

    # Step 6: Preserve still-feasible en_route assignments first
    for s in en_route_sos:
        asg = asg_by_sos_id.get(s["id"])
        if asg is None or asg["shelter_id"] is None:
            invalid_en_route_sos.append(s)
            continue
        sh_id = asg["shelter_id"]
        sh = shelters_by_id.get(sh_id)
        route_path = json.loads(asg["route_path_json"] or "[]")
        road_ids = json.loads(asg["route_road_ids_json"] or "[]")

        feasible, current_cost = is_existing_route_feasible(
            route_path=route_path,
            road_ids=road_ids,
            shelter=sh,
            zones_by_id=zones_by_id,
            roads_by_id=roads_by_id,
            available_capacity=ledger.get(sh_id, 0),
            group_size=int(s["group_size"]),
            require_capacity_check=False,  # en-route commitments are preserved even if capacity dropped
        )
        if feasible:
            ledger[sh_id] -= int(s["group_size"])
            if ledger[sh_id] < 0:
                ledger[sh_id] = 0
                alert_ids.append(
                    _log_event(
                        conn,
                        scenario_generation,
                        simulation_tick,
                        "over_capacity_commitment",
                        "warning",
                        f"Shelter {sh_id} is over capacity due to preserved en-route group {s['id']}.",
                        {"shelter_id": sh_id, "sos_id": s["id"]},
                    )
                )
            conn.execute(
                "UPDATE assignments SET total_cost = ?, updated_at = ? WHERE id = ?",
                (current_cost, now, asg["id"]),
            )
        else:
            invalid_en_route_sos.append(s)

    # Step 7: Reroute invalid en_route assignments next
    for s in invalid_en_route_sos:
        asg = asg_by_sos_id.get(s["id"])
        route_res = find_best_route(
            origin_zone_id=s["zone_id"],
            group_size=int(s["group_size"]),
            zones_by_id=zones_by_id,
            roads=roads,
            shelters=shelters,
            ledger_capacity_by_shelter=ledger,
            routing_cfg=routing_cfg,
        )
        if route_res is not None:
            new_sh_id = route_res["shelter_id"]
            ledger[new_sh_id] -= int(s["group_size"])
            old_sh_id = asg["shelter_id"] if asg else None
            if asg is not None:
                conn.execute(
                    """
                    UPDATE assignments
                    SET shelter_id = ?, route_path_json = ?, route_road_ids_json = ?,
                        total_cost = ?, status = 'en_route', route_version = route_version + 1,
                        previous_shelter_id = ?, reroute_reason = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        new_sh_id,
                        json.dumps(route_res["route_path"]),
                        json.dumps(route_res["road_ids"]),
                        route_res["total_cost"],
                        old_sh_id,
                        f"Rerouted en-route ({reason})",
                        now,
                        asg["id"],
                    ),
                )
            changed_routes.append(
                {
                    "sos_id": s["id"],
                    "from_shelter": old_sh_id,
                    "to_shelter": new_sh_id,
                    "reason": reason,
                }
            )
            alert_ids.append(
                _log_event(
                    conn,
                    scenario_generation,
                    simulation_tick,
                    "en_route_rerouted",
                    "warning",
                    f"En-route SOS {s['id']} rerouted to {new_sh_id}.",
                    {"sos_id": s["id"], "shelter_id": new_sh_id},
                )
            )
        else:
            if asg is not None:
                conn.execute(
                    """
                    UPDATE assignments
                    SET shelter_id = NULL, route_path_json = '[]', route_road_ids_json = '[]',
                        total_cost = NULL, status = 'no_route', route_version = route_version + 1,
                        previous_shelter_id = ?, reroute_reason = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        asg["shelter_id"],
                        f"No feasible route ({reason})",
                        now,
                        asg["id"],
                    ),
                )
            conn.execute(
                "UPDATE sos_reports SET status = 'unroutable', updated_at = ? WHERE id = ?",
                (now, s["id"]),
            )
            no_route_items.append(s["id"])
            alert_ids.append(
                _log_event(
                    conn,
                    scenario_generation,
                    simulation_tick,
                    "en_route_no_route",
                    "critical",
                    f"En-route SOS {s['id']} has no feasible evacuation route.",
                    {"sos_id": s["id"]},
                )
            )

    # Steps 8-10: Process remaining active SOS (assigned, open, unroutable)
    for s in other_sos:
        asg = asg_by_sos_id.get(s["id"])
        group_size = int(s["group_size"])

        keep_existing = False
        existing_cost = 0.0
        existing_feasible = False
        if asg is not None and asg["status"] == "assigned" and asg["shelter_id"] is not None:
            sh = shelters_by_id.get(asg["shelter_id"])
            route_path = json.loads(asg["route_path_json"] or "[]")
            road_ids = json.loads(asg["route_road_ids_json"] or "[]")
            existing_feasible, existing_cost = is_existing_route_feasible(
                route_path=route_path,
                road_ids=road_ids,
                shelter=sh,
                zones_by_id=zones_by_id,
                roads_by_id=roads_by_id,
                available_capacity=ledger.get(asg["shelter_id"], 0),
                group_size=group_size,
                require_capacity_check=True,
            )
            if existing_feasible and int(asg["pinned_by_coordinator"]) == 1:
                keep_existing = True

        best_route = find_best_route(
            origin_zone_id=s["zone_id"],
            group_size=group_size,
            zones_by_id=zones_by_id,
            roads=roads,
            shelters=shelters,
            ledger_capacity_by_shelter=ledger,
            routing_cfg=routing_cfg,
        )

        if existing_feasible and not keep_existing:
            if best_route is None or not (best_route["total_cost"] < sticky_factor * existing_cost):
                keep_existing = True

        if keep_existing and asg is not None:
            sh_id = asg["shelter_id"]
            ledger[sh_id] -= group_size
            conn.execute(
                "UPDATE assignments SET total_cost = ?, updated_at = ? WHERE id = ?",
                (existing_cost, now, asg["id"]),
            )
            if s["status"] != "assigned":
                conn.execute(
                    "UPDATE sos_reports SET status = 'assigned', updated_at = ? WHERE id = ?",
                    (now, s["id"]),
                )
        elif best_route is not None:
            new_sh_id = best_route["shelter_id"]
            ledger[new_sh_id] -= group_size
            new_path_json = json.dumps(best_route["route_path"])
            new_roads_json = json.dumps(best_route["road_ids"])

            if asg is not None:
                path_changed = (
                    asg["shelter_id"] != new_sh_id
                    or asg["route_path_json"] != new_path_json
                    or asg["status"] == "no_route"
                )
                new_ver = int(asg["route_version"]) + (1 if path_changed else 0)
                conn.execute(
                    """
                    UPDATE assignments
                    SET shelter_id = ?, route_path_json = ?, route_road_ids_json = ?,
                        total_cost = ?, status = 'assigned', route_version = ?,
                        previous_shelter_id = ?, reroute_reason = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        new_sh_id,
                        new_path_json,
                        new_roads_json,
                        best_route["total_cost"],
                        new_ver,
                        asg["shelter_id"] if path_changed else asg["previous_shelter_id"],
                        f"Reassigned ({reason})" if path_changed else asg["reroute_reason"],
                        now,
                        asg["id"],
                    ),
                )
                if path_changed:
                    changed_routes.append(
                        {
                            "sos_id": s["id"],
                            "from_shelter": asg["shelter_id"],
                            "to_shelter": new_sh_id,
                            "reason": reason,
                        }
                    )
            else:
                asg_id = f"ASG-{uuid.uuid4().hex[:8]}"
                conn.execute(
                    """
                    INSERT INTO assignments
                    (id, sos_id, shelter_id, group_size, route_path_json, route_road_ids_json,
                     total_cost, status, route_version, previous_shelter_id, reroute_reason,
                     pinned_by_coordinator, responder_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'assigned', 1, NULL, ?, 0, NULL, ?, ?)
                    """,
                    (
                        asg_id,
                        s["id"],
                        new_sh_id,
                        group_size,
                        new_path_json,
                        new_roads_json,
                        best_route["total_cost"],
                        f"Initial assignment ({reason})",
                        now,
                        now,
                    ),
                )
                changed_routes.append(
                    {
                        "sos_id": s["id"],
                        "from_shelter": None,
                        "to_shelter": new_sh_id,
                        "reason": reason,
                    }
                )
            conn.execute(
                "UPDATE sos_reports SET status = 'assigned', updated_at = ? WHERE id = ?",
                (now, s["id"]),
            )
        else:
            # No feasible route
            if asg is not None:
                was_routed = asg["status"] != "no_route"
                conn.execute(
                    """
                    UPDATE assignments
                    SET shelter_id = NULL, route_path_json = '[]', route_road_ids_json = '[]',
                        total_cost = NULL, status = 'no_route',
                        route_version = route_version + ?,
                        previous_shelter_id = ?, reroute_reason = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        1 if was_routed else 0,
                        asg["shelter_id"],
                        f"No feasible route ({reason})",
                        now,
                        asg["id"],
                    ),
                )
            else:
                asg_id = f"ASG-{uuid.uuid4().hex[:8]}"
                conn.execute(
                    """
                    INSERT INTO assignments
                    (id, sos_id, shelter_id, group_size, route_path_json, route_road_ids_json,
                     total_cost, status, route_version, previous_shelter_id, reroute_reason,
                     pinned_by_coordinator, responder_id, created_at, updated_at)
                    VALUES (?, ?, NULL, ?, '[]', '[]', NULL, 'no_route', 1, NULL, ?, 0, NULL, ?, ?)
                    """,
                    (
                        asg_id,
                        s["id"],
                        group_size,
                        f"No feasible route ({reason})",
                        now,
                        now,
                    ),
                )
            conn.execute(
                "UPDATE sos_reports SET status = 'unroutable', updated_at = ? WHERE id = ?",
                (now, s["id"]),
            )
            no_route_items.append(s["id"])
            alert_ids.append(
                _log_event(
                    conn,
                    scenario_generation,
                    simulation_tick,
                    "sos_unroutable",
                    "warning",
                    f"SOS {s['id']} in {s['zone_id']} has no feasible evacuation route.",
                    {"sos_id": s["id"], "zone_id": s["zone_id"]},
                )
            )

    # Check shelter pressure
    pressure_rows = conn.execute(
        "SELECT shelter_id, available_capacity, over_capacity_commitment FROM shelter_capacity_summary"
    ).fetchall()
    shelter_pressure = [dict(r) for r in pressure_rows]

    return {
        "reason": reason,
        "changed_ids": changed_ids or [],
        "changed_routes": changed_routes,
        "no_route_items": no_route_items,
        "escalated_priorities": escalated_priorities,
        "shelter_pressure": shelter_pressure,
        "alert_ids": alert_ids,
    }
