"""Resource allocation and Jain's fairness index engine (v1.0.2)."""
from __future__ import annotations

import json
import math
import sqlite3
import uuid
from typing import Any

from app.db import utc_now_iso


RESOURCE_TYPES = ("food", "energy", "medical")

DEFAULT_TARGET_PER_OCCUPANT = {"food": 2.0, "energy": 1.5, "medical": 1.0}
DEFAULT_MIN_TARGET_STOCK = {"food": 10, "energy": 10, "medical": 10}


def compute_jains_index(needs: list[int], allocated: list[int]) -> float:
    """Compute Jain's fairness index over shelters with positive need.

    - If no shelter has positive need -> 1.0
    - If positive need exists and all allocations are 0 -> 0.0
    """
    ratios: list[float] = []
    for need, alloc in zip(needs, allocated):
        if need > 0:
            ratios.append(alloc / need)
    if not ratios:
        return 1.0
    total_x = sum(ratios)
    if total_x <= 0.0:
        return 0.0
    sum_sq = sum(x * x for x in ratios)
    n = len(ratios)
    return round((total_x * total_x) / (n * sum_sq), 6)


def compute_allocation_plan(
    conn: sqlite3.Connection, scenario_config: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Compute integer unit-by-unit resource allocation preview without mutating DB."""
    res_cfg = (scenario_config or {}).get("resources", {})
    per_occ = {
        **DEFAULT_TARGET_PER_OCCUPANT,
        **res_cfg.get("target_stock_per_occupant", {}),
    }
    min_stock = {
        **DEFAULT_MIN_TARGET_STOCK,
        **res_cfg.get("minimum_target_stock", {}),
    }

    depot_row = conn.execute("SELECT * FROM depots ORDER BY id ASC LIMIT 1").fetchone()
    if depot_row is None:
        raise RuntimeError("Central depot not found")

    shelters = conn.execute(
        """
        SELECT s.*, scs.reserved_capacity, z.p_dangerous
        FROM shelters s
        JOIN shelter_capacity_summary scs ON scs.shelter_id = s.id
        JOIN zones z ON z.id = s.zone_id
        ORDER BY s.id ASC
        """
    ).fetchall()

    before_stock = {
        "depot": {
            "id": depot_row["id"],
            "food": int(depot_row["food_stock"]),
            "energy": int(depot_row["energy_stock"]),
            "medical": int(depot_row["medical_stock"]),
        },
        "shelters": {
            sh["id"]: {
                "food": int(sh["food_stock"]),
                "energy": int(sh["energy_stock"]),
                "medical": int(sh["medical_stock"]),
            }
            for sh in shelters
        },
    }

    allocations_by_shelter: dict[str, dict[str, int]] = {
        sh["id"]: {r: 0 for r in RESOURCE_TYPES} for sh in shelters
    }
    after_shelters: dict[str, dict[str, int]] = {
        sh["id"]: dict(before_stock["shelters"][sh["id"]]) for sh in shelters
    }
    after_depot = dict(before_stock["depot"])

    total_need: dict[str, int] = {}
    total_allocated: dict[str, int] = {}
    unmet_need: dict[str, int] = {}
    fulfilment_ratio: dict[str, float] = {}
    jain_fairness: dict[str, float] = {}

    for res in RESOURCE_TYPES:
        stock_col = f"{res}_stock"
        depot_avail = int(depot_row[stock_col])
        needs_map: dict[str, int] = {}
        remaining_need: dict[str, int] = {}
        p_danger_map: dict[str, float] = {}

        for sh in shelters:
            sh_id = sh["id"]
            headcount = int(sh["occupancy"]) + int(sh["reserved_capacity"])
            target = max(
                float(min_stock[res]),
                headcount * float(per_occ[res]),
            )
            need = max(0, math.ceil(target) - int(sh[stock_col]))
            needs_map[sh_id] = need
            remaining_need[sh_id] = need
            p_danger_map[sh_id] = float(sh["p_dangerous"])

        # Allocate 1 integer unit at a time
        while depot_avail > 0:
            candidates = [
                sh_id for sh_id, rem in remaining_need.items() if rem > 0
            ]
            if not candidates:
                break
            chosen = min(
                candidates,
                key=lambda sh_id: (
                    -(remaining_need[sh_id] * (1.0 + p_danger_map[sh_id])),
                    sh_id,
                ),
            )
            allocations_by_shelter[chosen][res] += 1
            remaining_need[chosen] -= 1
            depot_avail -= 1

        for sh in shelters:
            sh_id = sh["id"]
            after_shelters[sh_id][res] += allocations_by_shelter[sh_id][res]
        after_depot[res] = depot_avail

        t_need = sum(needs_map.values())
        t_alloc = sum(allocations_by_shelter[sh["id"]][res] for sh in shelters)
        total_need[res] = t_need
        total_allocated[res] = t_alloc
        unmet_need[res] = t_need - t_alloc
        fulfilment_ratio[res] = (
            1.0 if t_need == 0 else round(t_alloc / t_need, 6)
        )
        jain_fairness[res] = compute_jains_index(
            [needs_map[sh["id"]] for sh in shelters],
            [allocations_by_shelter[sh["id"]][res] for sh in shelters],
        )

    return {
        "depot_id": depot_row["id"],
        "allocations": allocations_by_shelter,
        "before_stock": before_stock,
        "after_stock": {"depot": after_depot, "shelters": after_shelters},
        "total_need": total_need,
        "total_allocated": total_allocated,
        "unmet_need": unmet_need,
        "fulfilment_ratio": fulfilment_ratio,
        "jain_fairness": jain_fairness,
    }


def commit_allocation_plan(
    conn: sqlite3.Connection,
    plan: dict[str, Any],
    scenario_generation: int,
    new_state_version: int,
) -> str:
    """Atomically apply a computed allocation plan to DB and record resource_events + allocation_runs."""
    now = utc_now_iso()
    depot_id = plan["depot_id"]
    after_depot = plan["after_stock"]["depot"]
    before_depot = plan["before_stock"]["depot"]

    conn.execute(
        """
        UPDATE depots
        SET food_stock = ?, energy_stock = ?, medical_stock = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            after_depot["food"],
            after_depot["energy"],
            after_depot["medical"],
            now,
            depot_id,
        ),
    )

    for res in RESOURCE_TYPES:
        delta = after_depot[res] - before_depot[res]
        if delta != 0:
            conn.execute(
                """
                INSERT INTO resource_events
                (id, scenario_generation, owner_type, owner_id, resource_type, quantity_delta, reason, created_at)
                VALUES (?, ?, 'depot', ?, ?, ?, 'Resource allocation commit', ?)
                """,
                (f"RE-{uuid.uuid4().hex[:8]}", scenario_generation, depot_id, res, delta, now),
            )

    for sh_id, res_alloc in plan["allocations"].items():
        after_sh = plan["after_stock"]["shelters"][sh_id]
        conn.execute(
            """
            UPDATE shelters
            SET food_stock = ?, energy_stock = ?, medical_stock = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                after_sh["food"],
                after_sh["energy"],
                after_sh["medical"],
                now,
                sh_id,
            ),
        )
        for res in RESOURCE_TYPES:
            qty = res_alloc[res]
            if qty > 0:
                conn.execute(
                    """
                    INSERT INTO resource_events
                    (id, scenario_generation, owner_type, owner_id, resource_type, quantity_delta, reason, created_at)
                    VALUES (?, ?, 'shelter', ?, ?, ?, 'Resource allocation commit', ?)
                    """,
                    (f"RE-{uuid.uuid4().hex[:8]}", scenario_generation, sh_id, res, qty, now),
                )

    run_id = f"ALLOC-{uuid.uuid4().hex[:8]}"
    conn.execute(
        """
        INSERT INTO allocation_runs
        (id, scenario_generation, state_version, committed, allocations_json, fairness_json, created_at)
        VALUES (?, ?, ?, 1, ?, ?, ?)
        """,
        (
            run_id,
            scenario_generation,
            new_state_version,
            json.dumps(plan["allocations"]),
            json.dumps(plan["jain_fairness"]),
            now,
        ),
    )
    return run_id
