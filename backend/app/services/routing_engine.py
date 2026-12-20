from __future__ import annotations

from typing import Any

from .multiverse_engine import MultiverseEngine, Planet


class EvacuationRoutingEngine:
    """Two-phase rescue planner with safe-path selection and finite resource reservation."""

    def __init__(self, graph: MultiverseEngine) -> None:
        self.graph = graph

    def plan(self, source_planet_id: str, civilian_count: int, level: str,
             heavy_load: bool = False) -> dict[str, Any]:
        requested = max(1, int(civilian_count))
        level_config = self.graph.level_config(level)
        reserve_pct = float(level_config["reserve_pct"])
        burn_multiplier = float(level_config["burn_multiplier"])
        destinations = self.graph.safe_destinations(source_planet_id, level, limit=80)
        if not destinations:
            return {"segments": [], "unmet_needs": self._shortfall(requested),
                    "routed_count": 0, "route_mode": "NO_SAFE_DESTINATION"}
        segments: list[dict[str, Any]] = []
        remaining = requested
        if heavy_load:
            for staging in destinations:
                if remaining <= 0:
                    break
                final_choice = next((item for item in destinations
                                     if item["planet_id"] != staging["planet_id"]), staging)
                capacity = self.graph.reserve_capacity(staging["planet_id"], remaining, reserve_pct, burn_multiplier)
                if capacity <= 0:
                    continue
                segments.append({
                    "planet_id": staging["planet_id"], "civilian_count": capacity,
                    "route": staging["path"], "route_edges": staging["path_edges"],
                    "required_final_planet_id": final_choice["planet_id"],
                    "status": "STAGED", "phase": 1, "burn_multiplier": burn_multiplier,
                })
                remaining -= capacity
        else:
            for destination in destinations:
                if remaining <= 0:
                    break
                amount = self.graph.reserve_capacity(destination["planet_id"], remaining, reserve_pct, burn_multiplier)
                if amount <= 0:
                    continue
                segments.append({
                    "planet_id": destination["planet_id"], "civilian_count": amount,
                    "route": destination["path"], "route_edges": destination["path_edges"],
                    "required_final_planet_id": destination["planet_id"],
                    "status": "IN_TRANSIT", "phase": 0, "burn_multiplier": burn_multiplier,
                })
                remaining -= amount
        return {
            "segments": segments,
            "unmet_needs": self._shortfall(remaining) if remaining else [],
            "routed_count": requested - remaining,
            "route_mode": "PHASE_1_NEAREST_SAFE_STAGING" if heavy_load else "DIRECT_PERMANENT_SAFE_ZONE",
        }

    def relocate_staged(self, segments: list[dict[str, Any]], level: str) -> list[dict[str, Any]]:
        outcomes: list[dict[str, Any]] = []
        level_config = self.graph.level_config(level)
        reserve_pct = float(level_config["reserve_pct"])
        burn_multiplier = float(level_config["burn_multiplier"])
        for segment in segments:
            if segment.get("status") != "STAGED":
                continue
            count = int(segment["civilian_count"])
            staging_id = segment["planet_id"]
            required_id = segment.get("required_final_planet_id")
            original_burn = float(segment.get("burn_multiplier", burn_multiplier))
            self.graph.release_capacity(staging_id, count, original_burn)
            candidates = self.graph.safe_destinations(staging_id, level, limit=80)
            candidates.sort(key=lambda item: (item["planet_id"] != required_id, item["distance"]))
            remaining = count
            relocations: list[dict[str, Any]] = []
            for candidate in candidates:
                if remaining <= 0:
                    break
                amount = self.graph.reserve_capacity(candidate["planet_id"], remaining, reserve_pct, burn_multiplier)
                if amount <= 0:
                    continue
                relocations.append({
                    "planet_id": candidate["planet_id"], "civilian_count": amount,
                    "route": candidate["path"], "route_edges": candidate["path_edges"],
                    "destination_universe_id": self.graph.planets[candidate["planet_id"]].universe_id,
                    "status": "SECURED", "phase": 2, "burn_multiplier": burn_multiplier,
                })
                remaining -= amount
            segment["status"] = "SECURED" if remaining == 0 else "STAGED"
            segment["phase2_segments"] = relocations
            if remaining > 0:
                # Re-reserve people who could not be placed so staging remains accounted for.
                restored = self.graph.reserve_capacity(staging_id, remaining, reserve_pct, original_burn)
                segment["civilian_count"] = restored
                segment["unmet_needs"] = self._shortfall(remaining - restored)
            else:
                segment["relocated_count"] = count
                segment["status"] = "SECURED"
            outcomes.append({"staging_planet_id": staging_id, "relocations": relocations,
                             "relocated_count": count - remaining, "remaining_staged": remaining})
        return outcomes

    @staticmethod
    def _shortfall(amount: int) -> list[dict[str, Any]]:
        if amount <= 0:
            return []
        return [{"resource": resource, "required": amount, "available": 0, "shortfall": amount}
                for resource in ("accommodation", "food", "energy", "medical")]

    def reroute(self, from_planet_id: str, to_planet_id: str, blocked_edge_id: str,
                level: str = "L1") -> dict[str, Any]:
        risk_multiplier = float(self.graph.level_config(level)["risk_multiplier"])
        path, distance, _, _ = self.graph.dijkstra(from_planet_id, to_planet_id,
                                                   blocked_edge_ids={blocked_edge_id},
                                                   risk_multiplier=risk_multiplier)
        if path:
            return {"route": path, "route_edges": self.graph.route_edges(path), "distance": round(distance, 3),
                    "rerouted": True}
        return {"route": [], "route_edges": [], "distance": None, "rerouted": False}
