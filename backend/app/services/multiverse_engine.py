from __future__ import annotations

import heapq
import math
import random
from dataclasses import asdict, dataclass, field
from typing import Any, Iterable


@dataclass(slots=True)
class Planet:
    id: str
    name: str
    universe_id: str
    star_system_id: str
    x: float
    y: float
    z: float
    orbit_radius: float
    orbit_speed: float
    planet_radius: float
    biome: str
    state: str
    hazard_level: float
    structural_integrity: float
    power_stability: float
    atmospheric_shield: float
    accommodation_cap: int
    accommodation_used: int
    food_cap: int
    food_used: int
    energy_cap: int
    energy_used: int
    medical_cap: int
    medical_used: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class StarSystem:
    id: str
    name: str
    universe_id: str
    x: float
    y: float
    z: float
    planet_ids: list[str] = field(default_factory=list)
    hyperlane_ids: list[str] = field(default_factory=list)
    is_wormhole_gate: bool = False

    def to_dict(self, planets: dict[str, Planet], include_planets: bool = True) -> dict[str, Any]:
        result = {
            "id": self.id, "name": self.name, "universe_id": self.universe_id,
            "x": self.x, "y": self.y, "z": self.z,
            "planet_count": len(self.planet_ids), "hyperlane_degree": len(self.hyperlane_ids),
            "is_wormhole_gate": self.is_wormhole_gate,
        }
        if include_planets:
            result["planets"] = [planets[planet_id].to_dict() for planet_id in self.planet_ids]
        return result


@dataclass(slots=True)
class Universe:
    id: str
    name: str
    x: float
    y: float
    z: float
    quantum_stability: float
    ambient_radiation: float
    star_system_ids: list[str] = field(default_factory=list)
    wormhole_edge_ids: list[str] = field(default_factory=list)
    dedicated_safe_zone: bool = False

    def to_dict(self, systems: dict[str, StarSystem], planets: dict[str, Planet], detail: bool = False) -> dict[str, Any]:
        result = {
            "id": self.id, "name": self.name, "x": self.x, "y": self.y, "z": self.z,
            "quantum_stability": round(self.quantum_stability, 2),
            "ambient_radiation": round(self.ambient_radiation, 2),
            "star_system_count": len(self.star_system_ids),
            "wormhole_degree": len(self.wormhole_edge_ids),
            "dedicated_safe_zone": self.dedicated_safe_zone,
            "safe_zone_label": "DEDICATED SAFE ZONE" if self.dedicated_safe_zone else None,
        }
        if detail:
            result["star_systems"] = [systems[system_id].to_dict(planets) for system_id in self.star_system_ids]
        return result


@dataclass(slots=True)
class Edge:
    id: str
    source: str
    target: str
    kind: str
    base_cost: float
    severed: bool = False
    hazard: str | None = None
    risk: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


LEVELS: dict[str, dict[str, float | int | str]] = {
    "L1": {"name": "ADVISORY", "spillover_hops": 0, "risk_multiplier": 1.2,
           "reserve_pct": 0.05, "burn_multiplier": 1.0, "transport_hazard_prob": 0.15},
    "L2": {"name": "LOCALIZED", "spillover_hops": 1, "risk_multiplier": 1.8,
           "reserve_pct": 0.10, "burn_multiplier": 1.15, "transport_hazard_prob": 0.35},
    "L3": {"name": "CASCADING", "spillover_hops": 2, "risk_multiplier": 3.2,
           "reserve_pct": 0.18, "burn_multiplier": 1.35, "transport_hazard_prob": 0.55},
    "L4": {"name": "MULTIVERSE BREACH", "spillover_hops": 3, "risk_multiplier": 5.5,
           "reserve_pct": 0.25, "burn_multiplier": 1.60, "transport_hazard_prob": 0.75},
}

BIOMES = ["Verdant", "Oceanic", "Crystalline", "Desert", "Tundra", "Volcanic", "Temperate", "Radiant"]
KNOWN_UNIVERSES = ["Nexus-Prime", "Nexus-Delta", "Nexus-Theta", "Nexus-Omega"]
DEDICATED_SAFE_ZONE_UNIVERSES = {"Nexus-Delta", "Nexus-Theta", "Nexus-Omega"}


class MultiverseEngine:
    """Deterministic, mutable multiverse graph with live safety evaluation."""

    def __init__(self, universe_count: int = 100, seed: int = 42) -> None:
        self.universe_count = max(100, min(500, int(universe_count)))
        self.seed = seed
        self.rng = random.Random(seed)
        self.universes: dict[str, Universe] = {}
        self.star_systems: dict[str, StarSystem] = {}
        self.planets: dict[str, Planet] = {}
        self.edges: dict[str, Edge] = {}
        self.adjacency: dict[str, list[str]] = {}
        self._generate()

    def _add_edge(self, source: str, target: str, kind: str, cost: float) -> Edge:
        edge_id = f"EDGE-{len(self.edges) + 1:06d}"
        edge = Edge(edge_id, source, target, kind, cost)
        self.edges[edge_id] = edge
        self.adjacency.setdefault(source, []).append(edge_id)
        self.adjacency.setdefault(target, []).append(edge_id)
        if kind == "WORMHOLE":
            source_universe = self.planets[source].universe_id
            target_universe = self.planets[target].universe_id
            self.universes[source_universe].wormhole_edge_ids.append(edge_id)
            self.universes[target_universe].wormhole_edge_ids.append(edge_id)
        else:
            source_system = self.star_systems[self.planets[source].star_system_id]
            target_system = self.star_systems[self.planets[target].star_system_id]
            if source_system.id != target_system.id:
                source_system.hyperlane_ids.append(edge_id)
                target_system.hyperlane_ids.append(edge_id)
        return edge

    def _generate(self) -> None:
        self.rng = random.Random(self.seed)
        for index in range(self.universe_count):
            universe_id = KNOWN_UNIVERSES[index] if index < len(KNOWN_UNIVERSES) else f"U-{index + 1:03d}"
            # Deterministic Fibonacci-sphere distribution fills 3D space instead of
            # placing every universe on a single donut-like ring.
            angle = index * 2.399963229728653
            z_fraction = 1.0 - 2.0 * (index + 0.5) / self.universe_count
            radial = math.sqrt(max(0.0, 1.0 - z_fraction * z_fraction))
            shell = self.rng.uniform(39.0, 72.0)
            safe_zone_positions = {
                "Nexus-Delta": (58.0, 24.0, 30.0),
                "Nexus-Theta": (55.0, -36.0, -22.0),
                "Nexus-Omega": (27.0, 52.0, -40.0),
            }
            x = math.cos(angle) * radial * shell
            y = math.sin(angle) * radial * shell
            z = z_fraction * shell
            if universe_id in safe_zone_positions:
                x, y, z = safe_zone_positions[universe_id]
            universe = Universe(
                id=universe_id, name=universe_id,
                x=round(x, 3), y=round(y, 3), z=round(z, 3),
                quantum_stability=round(self.rng.uniform(82, 99), 2),
                ambient_radiation=round(self.rng.uniform(2, 24), 2),
                dedicated_safe_zone=universe_id in DEDICATED_SAFE_ZONE_UNIVERSES,
            )
            self.universes[universe_id] = universe
            system_count = self.rng.randint(20, 24)
            for system_index in range(system_count):
                system_id = f"{universe_id}-SYS-{system_index + 1:02d}"
                theta = (system_index / system_count) * math.tau
                system = StarSystem(
                    id=system_id,
                    name=f"{universe_id} / {['Pegasus', 'Andromeda', 'Orion', 'Centauri', 'Helios'][system_index % 5]}-{system_index + 1:02d}",
                    universe_id=universe_id,
                    x=round(math.cos(theta) * self.rng.uniform(5, 18), 3),
                    y=round(math.sin(theta) * self.rng.uniform(5, 18), 3),
                    z=round(self.rng.uniform(-12, 12), 3),
                    is_wormhole_gate=system_index in {0, system_count - 1},
                )
                self.star_systems[system_id] = system
                universe.star_system_ids.append(system_id)
                planet_count = self.rng.randint(3, 5)
                for planet_index in range(planet_count):
                    planet_id = f"{system_id}-P{planet_index + 1}"
                    radius = round(self.rng.uniform(0.55, 1.45), 2)
                    planet = Planet(
                        id=planet_id,
                        name=f"{['Aster', 'Nova', 'Haven', 'Eos', 'Vesper'][planet_index]}-{system_index + 1:02d}",
                        universe_id=universe_id,
                        star_system_id=system_id,
                        x=round(system.x + math.cos(planet_index * math.tau / planet_count) * self.rng.uniform(2.5, 6), 3),
                        y=round(system.y + math.sin(planet_index * math.tau / planet_count) * self.rng.uniform(2.5, 6), 3),
                        z=round(system.z + self.rng.uniform(-2.5, 2.5), 3),
                        orbit_radius=round(self.rng.uniform(1.1, 4.8), 2),
                        orbit_speed=round(self.rng.uniform(0.08, 0.7), 3),
                        planet_radius=radius,
                        biome=self.rng.choice(BIOMES),
                        state="INTACT",
                        hazard_level=round(self.rng.uniform(4, 38), 2),
                        structural_integrity=round(self.rng.uniform(78, 100), 2),
                        power_stability=round(self.rng.uniform(75, 100), 2),
                        atmospheric_shield=round(self.rng.uniform(72, 100), 2),
                        accommodation_cap=self.rng.randint(1800, 4200), accommodation_used=self.rng.randint(100, 320),
                        food_cap=self.rng.randint(1800, 4200), food_used=self.rng.randint(100, 300),
                        energy_cap=self.rng.randint(1800, 4200), energy_used=self.rng.randint(100, 280),
                        medical_cap=self.rng.randint(1800, 4200), medical_used=self.rng.randint(80, 250),
                    )
                    self.planets[planet_id] = planet
                    self.adjacency[planet_id] = []
                    system.planet_ids.append(planet_id)

        # Dense local hyperlanes: every planetary node has at least two local links;
        # cross-system lanes add redundancy and bring every system to degree >= 3.
        for system in self.star_systems.values():
            ids = system.planet_ids
            count = len(ids)
            for i, source in enumerate(ids):
                for offset in (1, 2):
                    target = ids[(i + offset) % count]
                    if source != target and not self._has_edge(source, target):
                        self._add_edge(source, target, "HYPERLANE", self.rng.uniform(1.0, 2.8))
        for universe in self.universes.values():
            system_ids = universe.star_system_ids
            count = len(system_ids)
            for i, system_id in enumerate(system_ids):
                system = self.star_systems[system_id]
                next_system = self.star_systems[system_ids[(i + 1) % count]]
                chord_system = self.star_systems[system_ids[(i + 2) % count]]
                for planet_id in system.planet_ids:
                    self._add_edge(planet_id, next_system.planet_ids[0], "HYPERLANE", self.rng.uniform(2.0, 4.5))
                    self._add_edge(planet_id, chord_system.planet_ids[-1], "HYPERLANE", self.rng.uniform(2.5, 5.0))

        # Redundant bidirectional bridges: each universe connects to its next three
        # neighbors. This preserves alternative inter-universe paths after a sever.
        universe_ids = list(self.universes)
        for index, universe_id in enumerate(universe_ids):
            for offset in (1, 2, 3):
                target_id = universe_ids[(index + offset) % len(universe_ids)]
                if index < (index + offset) % len(universe_ids):
                    source_gate = self.star_systems[self.universes[universe_id].star_system_ids[-1]].planet_ids[-1]
                    target_gate = self.star_systems[self.universes[target_id].star_system_ids[0]].planet_ids[-1]
                    self._add_edge(source_gate, target_gate, "WORMHOLE", self.rng.uniform(5.0, 9.0))
        self._baseline_planets = {
            planet_id: {field_name: getattr(planet, field_name) for field_name in (
                "state", "hazard_level", "structural_integrity", "power_stability", "atmospheric_shield",
                "accommodation_cap", "accommodation_used", "food_cap", "food_used",
                "energy_cap", "energy_used", "medical_cap", "medical_used",
            )}
            for planet_id, planet in self.planets.items()
        }
        self._baseline_universes = {
            universe_id: {"quantum_stability": universe.quantum_stability,
                          "ambient_radiation": universe.ambient_radiation}
            for universe_id, universe in self.universes.items()
        }

    def _has_edge(self, source: str, target: str) -> bool:
        return any(
            (self.edges[edge_id].source == target or self.edges[edge_id].target == target)
            for edge_id in self.adjacency.get(source, [])
        )

    def crisis_level(self, active_alert_count: int, destruction_active: bool = False) -> str:
        if active_alert_count >= 11 or destruction_active:
            return "L4"
        if active_alert_count >= 6:
            return "L3"
        if active_alert_count >= 3:
            return "L2"
        if active_alert_count >= 1:
            return "L1"
        return "L1"

    def level_config(self, level: str) -> dict[str, float | int | str]:
        return dict(LEVELS.get(level, LEVELS["L1"]))

    def evaluate_planet_safety(self, planet_id: str, level: str = "L1") -> dict[str, Any]:
        planet = self.planets.get(planet_id)
        if planet is None:
            raise KeyError(f"UNKNOWN_PLANET:{planet_id}")
        config = self.level_config(level)
        reserve_pct = float(config["reserve_pct"])
        thresholds = {
            "hazard_level": (planet.hazard_level, 65.0, "HAZARD_ABOVE_THRESHOLD", "max"),
            "structural_integrity": (planet.structural_integrity, 55.0, "INTEGRITY_BELOW_THRESHOLD", "min"),
            "power_stability": (planet.power_stability, 50.0, "POWER_BELOW_THRESHOLD", "min"),
            "atmospheric_shield": (planet.atmospheric_shield, 45.0, "SANCTUARY_BELOW_THRESHOLD", "min"),
        }
        checks: list[dict[str, Any]] = []
        failures: list[str] = []
        state_passed = planet.state == "INTACT"
        checks.append({"metric": "state", "value": planet.state, "threshold": "INTACT", "passed": state_passed})
        if not state_passed:
            failures.append("STATE_NOT_INTACT")
        for metric, (value, threshold, reason, direction) in thresholds.items():
            passed = value <= threshold if direction == "max" else value >= threshold
            checks.append({"metric": metric, "value": value, "threshold": threshold, "passed": passed})
            if not passed:
                failures.append(reason)
        capacity_passed = True
        for resource in ("accommodation", "food", "energy", "medical"):
            cap = getattr(planet, f"{resource}_cap")
            used = getattr(planet, f"{resource}_used")
            remaining = max(0, cap - used)
            threshold = math.ceil(cap * reserve_pct)
            passed = remaining > threshold
            checks.append({"metric": f"{resource}_headroom", "value": remaining,
                           "threshold": f"> {threshold} ({reserve_pct:.0%} reserve)", "passed": passed})
            if not passed:
                capacity_passed = False
        if not capacity_passed:
            failures.append("CAPACITY_RESERVE_BREACH")
        active_links = [edge_id for edge_id in self.adjacency.get(planet_id, [])
                        if not self.edges[edge_id].severed and self.edges[edge_id].hazard is None]
        reachable = len(active_links) >= 1
        checks.append({"metric": "reachable_hyperlane", "value": len(active_links), "threshold": ">= 1", "passed": reachable})
        if not reachable:
            failures.append("NO_REACHABLE_HYPERLANE")
        passed_count = sum(1 for item in checks if item["passed"])
        score = round(100 * passed_count / max(1, len(checks)), 1)
        critical_failures = [reason for reason in failures if reason != "CAPACITY_RESERVE_BREACH"]
        if not failures:
            status = "SAFE"
        elif critical_failures:
            status = "UNSAFE"
        else:
            status = "AT_RISK"
        return {"planet_id": planet_id, "status": status, "score": score,
                "checks": checks, "failure_reasons": failures, "crisis_level": level}

    def dijkstra(self, source: str, target: str | None = None,
                 blocked_edge_ids: Iterable[str] = (), risk_multiplier: float = 1.0
                 ) -> tuple[list[str], float, dict[str, float], dict[str, str]]:
        if source not in self.planets:
            raise KeyError(f"UNKNOWN_PLANET:{source}")
        blocked = set(blocked_edge_ids)
        distances: dict[str, float] = {source: 0.0}
        previous: dict[str, str] = {}
        previous_edge: dict[str, str] = {}
        queue: list[tuple[float, str]] = [(0.0, source)]
        while queue:
            distance, node = heapq.heappop(queue)
            if distance > distances.get(node, float("inf")):
                continue
            if target is not None and node == target:
                break
            for edge_id in self.adjacency.get(node, []):
                edge = self.edges[edge_id]
                if edge.severed or edge_id in blocked or edge.hazard is not None:
                    continue
                neighbor = edge.target if edge.source == node else edge.source
                hazard_penalty = edge.risk * 3.0 * max(1.0, risk_multiplier)
                cost = edge.base_cost + hazard_penalty + (4.0 if edge.kind == "WORMHOLE" else 0.0)
                new_distance = distance + cost
                if new_distance < distances.get(neighbor, float("inf")):
                    distances[neighbor] = new_distance
                    previous[neighbor] = node
                    previous_edge[neighbor] = edge_id
                    heapq.heappush(queue, (new_distance, neighbor))
        if target is None:
            return [], 0.0, distances, previous
        if target not in distances:
            return [], float("inf"), distances, previous
        path = [target]
        while path[-1] != source:
            path.append(previous[path[-1]])
        path.reverse()
        return path, distances[target], distances, previous

    def route_edges(self, path: list[str]) -> list[str]:
        result: list[str] = []
        for source, target in zip(path, path[1:]):
            edge_id = next((candidate for candidate in self.adjacency[source]
                            if ((self.edges[candidate].source == source and self.edges[candidate].target == target)
                                or (self.edges[candidate].source == target and self.edges[candidate].target == source))
                            and not self.edges[candidate].severed and self.edges[candidate].hazard is None), None)
            if edge_id:
                result.append(edge_id)
        return result

    def safe_destinations(self, source: str, level: str = "L1", limit: int | None = None) -> list[dict[str, Any]]:
        risk_multiplier = float(self.level_config(level)["risk_multiplier"])
        _, _, distances, previous = self.dijkstra(source, risk_multiplier=risk_multiplier)
        candidates: list[tuple[float, str]] = []
        for planet_id in self.planets:
            if planet_id == source or planet_id not in distances:
                continue
            evaluation = self.evaluate_planet_safety(planet_id, level)
            if evaluation["status"] == "SAFE":
                candidates.append((distances[planet_id], planet_id))
        candidates.sort(key=lambda item: (
            not self.universes[self.planets[item[1]].universe_id].dedicated_safe_zone,
            item[0], item[1],
        ))
        result = []
        for distance, planet_id in candidates[:limit]:
            cursor = planet_id
            path = [cursor]
            while cursor != source and cursor in previous:
                cursor = previous[cursor]
                path.append(cursor)
            path.reverse()
            result.append({"planet_id": planet_id, "distance": round(distance, 3), "path": path,
                           "path_edges": self.route_edges(path), "safety": self.evaluate_planet_safety(planet_id, level)})
        return result

    def mutate_planet(self, planet_id: str, **changes: Any) -> Planet:
        planet = self.planets[planet_id]
        allowed = {"state", "hazard_level", "structural_integrity", "power_stability", "atmospheric_shield"}
        for key, value in changes.items():
            if key not in allowed:
                raise ValueError(f"PLANET_FIELD_NOT_MUTABLE:{key}")
            setattr(planet, key, value)
        return planet

    def sever_edge(self, edge_id: str) -> Edge:
        edge = self.edges[edge_id]
        edge.severed = True
        return edge

    def available_capacity(self, planet: Planet, resource: str, reserve_pct: float) -> int:
        cap = int(getattr(planet, f"{resource}_cap"))
        used = int(getattr(planet, f"{resource}_used"))
        return max(0, cap - used - math.ceil(cap * reserve_pct))

    def reserve_capacity(self, planet_id: str, amount: int, reserve_pct: float,
                         burn_multiplier: float = 1.0) -> int:
        planet = self.planets[planet_id]
        burn = max(1.0, float(burn_multiplier))
        non_energy = min(self.available_capacity(planet, resource, reserve_pct)
                         for resource in ("accommodation", "food", "medical"))
        energy_people = math.floor(self.available_capacity(planet, "energy", reserve_pct) / burn)
        reserved = min(max(0, amount), non_energy, energy_people)
        for resource in ("accommodation", "food", "medical"):
            setattr(planet, f"{resource}_used", getattr(planet, f"{resource}_used") + reserved)
        planet.energy_used += math.ceil(reserved * burn)
        return reserved

    def release_capacity(self, planet_id: str, amount: int, burn_multiplier: float = 1.0) -> None:
        planet = self.planets[planet_id]
        for resource in ("accommodation", "food", "medical"):
            field_name = f"{resource}_used"
            setattr(planet, field_name, max(0, getattr(planet, field_name) - amount))
        planet.energy_used = max(0, planet.energy_used - math.ceil(amount * max(1.0, burn_multiplier)))

    def universe_summary(self) -> dict[str, Any]:
        bridges = [
            {"edge_id": edge.id,
             "source_universe": self.planets[edge.source].universe_id,
             "target_universe": self.planets[edge.target].universe_id,
             "source_planet_id": edge.source, "target_planet_id": edge.target}
            for edge in self.edges.values() if edge.kind == "WORMHOLE"
        ]
        return {"universe_count": len(self.universes), "star_system_count": len(self.star_systems),
                "planet_count": len(self.planets), "universes": [universe.to_dict(self.star_systems, self.planets)
                                                                      for universe in self.universes.values()],
                "wormhole_bridges": bridges}

    def universe_detail(self, universe_id: str) -> dict[str, Any]:
        if universe_id not in self.universes:
            raise KeyError(f"UNKNOWN_UNIVERSE:{universe_id}")
        return self.universes[universe_id].to_dict(self.star_systems, self.planets, detail=True)

    def planet_detail(self, planet_id: str, level: str = "L1") -> dict[str, Any]:
        planet = self.planets[planet_id]
        return {**planet.to_dict(), "safety": self.evaluate_planet_safety(planet_id, level)}

    def reset_dynamic_state(self) -> None:
        for planet_id, planet in self.planets.items():
            for field_name, value in self._baseline_planets[planet_id].items():
                setattr(planet, field_name, value)
        for edge in self.edges.values():
            edge.severed = False
            edge.hazard = None
            edge.risk = 0.0
        for universe_id, universe in self.universes.items():
            baseline = self._baseline_universes[universe_id]
            universe.quantum_stability = baseline["quantum_stability"]
            universe.ambient_radiation = baseline["ambient_radiation"]
