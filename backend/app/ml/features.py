"""Canonical feature extraction and deterministic policy for Model A and Model B."""
from __future__ import annotations

from collections import deque
from typing import Any

from app.services.simulation import build_base_adjacency


MODEL_A_FEATURES: list[str] = [
    "hazard_intensity",
    "neighbour_hazard_avg",
    "hazard_trend",
    "structural_stability",
    "disruption_level",
    "population_density",
    "source_intensity",
    "mitigation_level",
    "extra_hazard_intensity",
]

MODEL_A_CLASSES: list[str] = ["safe", "warning", "dangerous"]

MODEL_B_FEATURES: list[str] = [
    "group_size",
    "injury_level",
    "mobility_limit",
    "distance_to_danger_hops",
    "medical_flag",
    "food_flag",
    "energy_flag",
    "kw_bleeding",
    "kw_trapped",
    "kw_children",
]

MODEL_B_CLASSES: list[str] = ["routine", "urgent", "immediate"]


def extract_model_a_features(zone: dict[str, Any]) -> list[float]:
    """Extract the exact 9-float feature vector for Model A from a zone dict."""
    return [float(zone[name]) for name in MODEL_A_FEATURES]


def compute_distance_to_danger_hops(
    origin_zone_id: str,
    zones: list[dict[str, Any]],
    roads: list[dict[str, Any]],
) -> int:
    """Shortest hop count in base road graph (ignoring is_blocked) to any effective-dangerous zone.

    Returns 10 if no effective-dangerous zone is reachable; result is clipped to [0, 10].
    """
    dangerous_ids = {
        z["id"] for z in zones if z.get("effective_status") == "dangerous"
    }
    if not dangerous_ids:
        return 10
    if origin_zone_id in dangerous_ids:
        return 0

    zone_ids = [z["id"] for z in zones]
    adj = build_base_adjacency(zone_ids, roads)
    visited = {origin_zone_id}
    q: deque[tuple[str, int]] = deque([(origin_zone_id, 0)])
    while q:
        u, dist = q.popleft()
        if dist >= 10:
            continue
        for v in adj.get(u, []):
            if v in dangerous_ids:
                return min(10, dist + 1)
            if v not in visited:
                visited.add(v)
                q.append((v, dist + 1))
    return 10


def extract_model_b_features(
    sos: dict[str, Any],
    distance_to_danger_hops: int,
) -> list[float]:
    """Extract the exact 10-numeric feature vector for Model B."""
    group_size = max(1, min(50, int(sos["group_size"])))
    injury_level = max(0, min(3, int(sos["injury_level"])))
    mobility_limit = 1 if int(sos.get("mobility_limit", 0)) else 0
    hops = max(0, min(10, int(distance_to_danger_hops)))

    supply_need = str(sos.get("supply_need", "none")).lower()
    medical_flag = 1 if supply_need in ("medical", "all") else 0
    food_flag = 1 if supply_need in ("food", "all") else 0
    energy_flag = 1 if supply_need in ("energy", "all") else 0

    note_lower = str(sos.get("note", "")).lower()
    kw_bleeding = 1 if any(k in note_lower for k in ("bleed", "blood", "hemorrhag")) else 0
    kw_trapped = 1 if any(k in note_lower for k in ("trapped", "trap", "pinned", "collapsed", "stuck")) else 0
    kw_children = 1 if any(k in note_lower for k in ("child", "children", "baby", "infant", "kid", "kids")) else 0

    return [
        float(group_size),
        float(injury_level),
        float(mobility_limit),
        float(hops),
        float(medical_flag),
        float(food_flag),
        float(energy_flag),
        float(kw_bleeding),
        float(kw_trapped),
        float(kw_children),
    ]


def deterministic_triage_policy(features: list[float]) -> tuple[str, float]:
    """Compute canonical deterministic SOS triage label and score from 10-element feature vector."""
    (
        group_size,
        injury_level,
        mobility_limit,
        distance_to_danger_hops,
        medical_flag,
        food_flag,
        energy_flag,
        kw_bleeding,
        kw_trapped,
        kw_children,
    ) = features

    injury_norm = injury_level / 3.0
    size_norm = min(group_size, 50.0) / 50.0
    danger_proximity = max(0.0, 1.0 - distance_to_danger_hops / 10.0)

    score = (
        0.30 * injury_norm
        + 0.15 * size_norm
        + 0.15 * mobility_limit
        + 0.15 * danger_proximity
        + 0.10 * medical_flag
        + 0.05 * food_flag
        + 0.05 * energy_flag
        + 0.02 * kw_bleeding
        + 0.02 * kw_trapped
        + 0.01 * kw_children
    )
    score = max(0.0, min(1.0, float(score)))
    if score >= 0.65:
        label = "immediate"
    elif score >= 0.35:
        label = "urgent"
    else:
        label = "routine"
    return label, score
