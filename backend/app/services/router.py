"""Risk-aware Dijkstra evacuation router (classical algorithm, v1.0.2)."""
from __future__ import annotations

from typing import Any

import networkx as nx


def compute_edge_cost(
    distance_units: float,
    u_zone: dict[str, Any],
    v_zone: dict[str, Any],
    risk_weight_danger: float = 2.5,
    risk_weight_warning: float = 1.0,
) -> float:
    """Compute risk-penalized undirected edge cost."""
    mean_p_danger = (float(u_zone["p_dangerous"]) + float(v_zone["p_dangerous"])) / 2.0
    mean_p_warning = (float(u_zone["p_warning"]) + float(v_zone["p_warning"])) / 2.0
    return float(distance_units) * (
        1.0 + risk_weight_danger * mean_p_danger + risk_weight_warning * mean_p_warning
    )


def build_routable_graph(
    origin_zone_id: str,
    zones_by_id: dict[str, dict[str, Any]],
    roads: list[dict[str, Any]],
    routing_cfg: dict[str, Any] | None = None,
) -> tuple[nx.Graph, dict[tuple[str, str], str]]:
    """Build undirected NetworkX graph excluding blocked roads and dangerous intermediate nodes.

    Allows `origin_zone_id` even if its effective_status == 'dangerous' so civilians can escape.
    """
    cfg = routing_cfg or {}
    w_danger = float(cfg.get("risk_weight_danger", 2.5))
    w_warning = float(cfg.get("risk_weight_warning", 1.0))

    allowed_nodes = {
        zid
        for zid, z in zones_by_id.items()
        if z.get("effective_status") != "dangerous" or zid == origin_zone_id
    }

    graph = nx.Graph()
    for zid in allowed_nodes:
        graph.add_node(zid)

    road_lookup: dict[tuple[str, str], str] = {}
    for r in roads:
        if int(r["is_blocked"]) != 0:
            continue
        u = r["from_zone_id"]
        v = r["to_zone_id"]
        if u not in allowed_nodes or v not in allowed_nodes:
            continue
        cost = compute_edge_cost(
            float(r["distance_units"]),
            zones_by_id[u],
            zones_by_id[v],
            w_danger,
            w_warning,
        )
        edge_key = (min(u, v), max(u, v))
        # If parallel roads ever existed, keep cheaper one
        if graph.has_edge(u, v):
            if cost < graph[u][v]["weight"]:
                graph[u][v]["weight"] = cost
                road_lookup[edge_key] = r["id"]
        else:
            graph.add_edge(u, v, weight=cost)
            road_lookup[edge_key] = r["id"]

    return graph, road_lookup


def path_to_road_ids(
    route_path: list[str], road_lookup: dict[tuple[str, str], str]
) -> list[str]:
    """Convert a sequence of zone IDs into the corresponding road IDs."""
    road_ids: list[str] = []
    for i in range(len(route_path) - 1):
        u, v = route_path[i], route_path[i + 1]
        road_ids.append(road_lookup[(min(u, v), max(u, v))])
    return road_ids


def is_existing_route_feasible(
    route_path: list[str],
    road_ids: list[str],
    shelter: dict[str, Any] | None,
    zones_by_id: dict[str, dict[str, Any]],
    roads_by_id: dict[str, dict[str, Any]],
    available_capacity: int,
    group_size: int,
    require_capacity_check: bool = True,
) -> tuple[bool, float]:
    """Check if an existing route & destination remain valid and recompute its current cost."""
    if not route_path or shelter is None:
        return False, 0.0
    if shelter.get("operational_status") != "open":
        return False, 0.0
    dest_zone = zones_by_id.get(shelter["zone_id"])
    if dest_zone is None or dest_zone.get("effective_status") == "dangerous":
        return False, 0.0
    if route_path[-1] != shelter["zone_id"]:
        return False, 0.0
    if require_capacity_check and available_capacity < group_size:
        return False, 0.0
    if len(road_ids) != max(0, len(route_path) - 1):
        return False, 0.0

    # Intermediate and destination nodes must not be dangerous (origin may be dangerous)
    for idx, zid in enumerate(route_path):
        z = zones_by_id.get(zid)
        if z is None:
            return False, 0.0
        if idx > 0 and z.get("effective_status") == "dangerous":
            return False, 0.0

    total_cost = 0.0
    for i, rid in enumerate(road_ids):
        r = roads_by_id.get(rid)
        if r is None or int(r["is_blocked"]) != 0:
            return False, 0.0
        u, v = route_path[i], route_path[i + 1]
        if {r["from_zone_id"], r["to_zone_id"]} != {u, v}:
            return False, 0.0
        total_cost += compute_edge_cost(
            float(r["distance_units"]), zones_by_id[u], zones_by_id[v]
        )

    return True, round(total_cost, 6)


def find_best_route(
    origin_zone_id: str,
    group_size: int,
    zones_by_id: dict[str, dict[str, Any]],
    roads: list[dict[str, Any]],
    shelters: list[dict[str, Any]],
    ledger_capacity_by_shelter: dict[str, int],
    preferred_shelter_id: str | None = None,
    routing_cfg: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Find minimum-cost feasible evacuation route to an eligible shelter.

    Tie-break: total_cost ASC, shelter_id ASC, lexicographic route_path ASC.
    Returns None if no feasible route exists.
    """
    if origin_zone_id not in zones_by_id:
        return None

    graph, road_lookup = build_routable_graph(
        origin_zone_id, zones_by_id, roads, routing_cfg
    )

    candidates: list[tuple[float, str, tuple[str, ...], list[str], int]] = []
    for sh in shelters:
        sh_id = sh["id"]
        if preferred_shelter_id and sh_id != preferred_shelter_id:
            continue
        if sh.get("operational_status") != "open":
            continue
        dest_zone_id = sh["zone_id"]
        dest_zone = zones_by_id.get(dest_zone_id)
        if dest_zone is None or dest_zone.get("effective_status") == "dangerous":
            continue
        avail = int(ledger_capacity_by_shelter.get(sh_id, 0))
        if avail < group_size:
            continue
        if dest_zone_id not in graph:
            continue

        try:
            if origin_zone_id == dest_zone_id:
                best_path = [origin_zone_id]
                cost = 0.0
            else:
                all_paths = list(
                    nx.all_shortest_paths(
                        graph, source=origin_zone_id, target=dest_zone_id, weight="weight"
                    )
                )
                best_path = min(all_paths, key=lambda p: tuple(p))
                cost = sum(
                    graph[best_path[i]][best_path[i + 1]]["weight"]
                    for i in range(len(best_path) - 1)
                )
            r_ids = path_to_road_ids(best_path, road_lookup)
            candidates.append((round(float(cost), 6), sh_id, tuple(best_path), r_ids, avail))
        except nx.NetworkXNoPath:
            continue

    if not candidates:
        return None

    candidates.sort(key=lambda item: (item[0], item[1], item[2]))
    best_cost, best_sh_id, best_path_tuple, best_r_ids, best_avail = candidates[0]
    return {
        "feasible": True,
        "shelter_id": best_sh_id,
        "route_path": list(best_path_tuple),
        "road_ids": best_r_ids,
        "total_cost": best_cost,
        "available_capacity": best_avail,
        "explanation": (
            f"Routed {group_size} people from {origin_zone_id} to {best_sh_id} "
            f"via {' -> '.join(best_path_tuple)} (cost {best_cost:.2f})."
        ),
    }
