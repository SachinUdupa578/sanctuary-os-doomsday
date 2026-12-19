"""Deterministic discrete-time disaster simulation engine (v1.0.2).

Single pure function `step_world(previous_snapshot, scenario_config)` shared by:
1. Runtime simulation ticks (scheduled and manual).
2. Synthetic ML training-data generation.
3. Replay and unit tests.
"""
from __future__ import annotations

from copy import deepcopy
from typing import Any


SAFE_MAX_EXCLUSIVE = 0.35
WARNING_MAX_EXCLUSIVE = 0.65

DEFAULT_COEFFICIENTS = {
    "self_hazard": 0.50,
    "neighbour_hazard": 0.25,
    "source_intensity": 0.12,
    "disruption": 0.08,
    "extra_hazard": 0.08,
    "structural_instability": 0.05,
    "mitigation": 0.18,
    "source_decay": 0.85,
}


def clamp(val: float, low: float = 0.0, high: float = 1.0) -> float:
    """Clamp a float to [low, high]."""
    return max(low, min(high, float(val)))


def derive_zone_status(hazard_intensity: float, thresholds: dict[str, Any] | None = None) -> str:
    """Derive canonical zone status from raw hazard_intensity."""
    safe_max = float((thresholds or {}).get("safe_max_exclusive", SAFE_MAX_EXCLUSIVE))
    warn_max = float((thresholds or {}).get("warning_max_exclusive", WARNING_MAX_EXCLUSIVE))
    if hazard_intensity < safe_max:
        return "safe"
    if hazard_intensity < warn_max:
        return "warning"
    return "dangerous"


def derive_effective_status(
    hazard_intensity: float,
    override_status: str | None,
    thresholds: dict[str, Any] | None = None,
) -> str:
    """Return coordinator override if set, otherwise derived current_status."""
    if override_status is not None:
        return override_status
    return derive_zone_status(hazard_intensity, thresholds)


def build_base_adjacency(
    zone_ids: list[str], roads: list[dict[str, Any]]
) -> dict[str, list[str]]:
    """Build undirected base-road adjacency (includes blocked roads for physical hazard spread)."""
    adj: dict[str, set[str]] = {zid: set() for zid in zone_ids}
    for r in roads:
        u = r["from_zone_id"]
        v = r["to_zone_id"]
        if u in adj and v in adj:
            adj[u].add(v)
            adj[v].add(u)
    return {zid: sorted(nbrs) for zid, nbrs in adj.items()}


def compute_neighbour_averages(
    hazard_by_id: dict[str, float], adjacency: dict[str, list[str]]
) -> dict[str, float]:
    """Compute arithmetic mean of neighbour hazard_intensity; isolated zone -> 0.0."""
    averages: dict[str, float] = {}
    for zid, nbrs in adjacency.items():
        if not nbrs:
            averages[zid] = 0.0
        else:
            averages[zid] = sum(hazard_by_id[n] for n in nbrs) / len(nbrs)
    return averages


def step_world(
    previous_snapshot: dict[str, Any], scenario_config: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Advance the world by exactly one deterministic tick using simultaneous zone updates.

    `previous_snapshot` must contain:
      - `zones`: list of zone dicts
      - `roads`: list of road dicts
    Returns a new snapshot dict with updated `zones` (and copied `roads`).
    """
    sim_cfg = (scenario_config or {}).get("simulation", {})
    coeffs = {**DEFAULT_COEFFICIENTS, **sim_cfg.get("step_coefficients", {})}
    thresholds = sim_cfg.get("thresholds", {})

    prev_zones = previous_snapshot["zones"]
    roads = previous_snapshot["roads"]
    zone_ids = [z["id"] for z in prev_zones]
    adjacency = build_base_adjacency(zone_ids, roads)

    prev_hazard_by_id = {z["id"]: float(z["hazard_intensity"]) for z in prev_zones}
    prev_nbr_avg = compute_neighbour_averages(prev_hazard_by_id, adjacency)

    next_zones: list[dict[str, Any]] = []
    next_hazard_by_id: dict[str, float] = {}

    for z in prev_zones:
        zid = z["id"]
        h_prev = prev_hazard_by_id[zid]
        nbr_avg = prev_nbr_avg[zid]
        src_prev = float(z["source_intensity"])
        disruption = float(z["disruption_level"])
        extra_haz = float(z["extra_hazard_intensity"])
        stability = float(z["structural_stability"])
        mitigation = float(z["mitigation_level"])

        h_next = clamp(
            coeffs["self_hazard"] * h_prev
            + coeffs["neighbour_hazard"] * nbr_avg
            + coeffs["source_intensity"] * src_prev
            + coeffs["disruption"] * disruption
            + coeffs["extra_hazard"] * extra_haz
            + coeffs["structural_instability"] * (1.0 - stability)
            - coeffs["mitigation"] * mitigation,
            0.0,
            1.0,
        )
        src_next = clamp(coeffs["source_decay"] * src_prev, 0.0, 1.0)
        trend_next = clamp(h_next - h_prev, -1.0, 1.0)

        nz = deepcopy(z)
        nz["hazard_intensity"] = h_next
        nz["source_intensity"] = src_next
        nz["hazard_trend"] = trend_next
        nz["current_status"] = derive_zone_status(h_next, thresholds)
        nz["effective_status"] = derive_effective_status(
            h_next, nz.get("override_status"), thresholds
        )
        next_zones.append(nz)
        next_hazard_by_id[zid] = h_next

    # Update neighbour_hazard_avg on the new snapshot so tick t+1 features reflect tick t+1 neighbours
    next_nbr_avg = compute_neighbour_averages(next_hazard_by_id, adjacency)
    for nz in next_zones:
        nz["neighbour_hazard_avg"] = next_nbr_avg[nz["id"]]

    next_snapshot = deepcopy(previous_snapshot)
    next_snapshot["zones"] = next_zones
    if "simulation_tick" in next_snapshot:
        next_snapshot["simulation_tick"] = int(next_snapshot["simulation_tick"]) + 1
    return next_snapshot
