from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .hero_config import HERO_CONFIG, public_hero_metadata


@dataclass(slots=True)
class Hero:
    id: str
    name: str
    callsign: str | None
    role: str
    voice_vibe: str
    voice_profile: dict[str, Any]
    strengths: tuple[str, ...]
    resistances: tuple[str, ...]
    carrying_capacity: int
    speed: int
    inter_universe: bool
    portrait_key: str
    avatar_path: str
    active_task_count: int = 0
    status: str = "AVAILABLE"
    current_mission_ids: list[str] = field(default_factory=list)

    @property
    def alias(self) -> str:
        return self.name

    def to_dict(self) -> dict[str, Any]:
        return public_hero_metadata(self)


class HeroAssessmentAgent:
    """Deterministic multi-attribute assessment over the canonical seven-hero roster."""

    def __init__(self) -> None:
        self.heroes: dict[str, Hero] = {}
        for config in HERO_CONFIG:
            hero_id = str(config["id"])
            self.heroes[hero_id] = Hero(
                id=hero_id,
                name=str(config["name"]),
                callsign=config["callsign"],
                role=str(config["role"]),
                voice_vibe=str(config["voice_vibe"]),
                voice_profile=dict(config["voice"]),
                strengths=tuple(config["strengths"]),
                resistances=tuple(config["resistances"]),
                carrying_capacity=int(config["carrying_capacity"]),
                speed=int(config["speed"]),
                inter_universe=bool(config["inter_universe"]),
                portrait_key=f"{hero_id}.png",
                avatar_path=f"/heroes/{hero_id}.png",
            )
        self.hazard_strength = {
            "ASTEROID_BARRAGE": ("debris_defense", "field_engineering", "tactical_command"),
            "QUANTUM_STORM": ("cosmic_storm_immunity", "quantum_signal_shielding", "storm_immunity"),
            "RADIATION_FLARE": ("radiation_resistance", "hazard_intelligence"),
            "VOID_RIFT": ("rift_specialist", "wormhole_repair", "dimensional_strategy"),
        }

    def assess(self, hazard_type: str, civilian_count: int, origin_universe: str,
               forced_hero_id: str | None = None) -> dict[str, Any]:
        if forced_hero_id:
            forced = self.heroes.get(forced_hero_id)
            if forced is None:
                raise ValueError(f"UNKNOWN_HERO:{forced_hero_id}")
            if forced.role == "Command Director":
                raise ValueError("COMMAND_DIRECTOR_CANNOT_BE_ASSIGNED_AS_FIELD_HERO")
            candidates = [forced]
        else:
            # Marcus Hale remains part of the seven-person command roster but is
            # the Director, not a deployable field specialist.
            candidates = [hero for hero in self.heroes.values() if hero.role != "Command Director"]

        matching_strengths = self.hazard_strength.get(hazard_type, ())
        scored: list[dict[str, Any]] = []
        for hero in candidates:
            matched = set(matching_strengths).intersection(hero.strengths)
            capability = 34.0 if matched else (28.0 if hero.inter_universe and hazard_type == "VOID_RIFT" else 20.0)
            resistance = 28.0 if hazard_type in hero.resistances else 7.0
            capacity_fit = 22.0 if civilian_count <= hero.carrying_capacity else max(
                2.0, 22.0 * hero.carrying_capacity / max(1, civilian_count)
            )
            transit = hero.speed * (0.17 if hero.inter_universe else 0.13)
            if origin_universe != "Nexus-Prime" and not hero.inter_universe:
                transit -= 18.0
            workload_penalty = hero.active_task_count * 18.0
            total = capability + resistance + capacity_fit + transit - workload_penalty
            scored.append({
                "hero_id": hero.id,
                "hero_name": hero.name,
                "capability_match": round(capability, 2),
                "hazard_resistance": round(resistance, 2),
                "capacity_fit": round(capacity_fit, 2),
                "transit_speed": round(transit, 2),
                "workload_penalty": round(workload_penalty, 2),
                "score": round(total, 2),
            })
        scored.sort(key=lambda item: (-item["score"], item["hero_id"]))
        winner = self.heroes[scored[0]["hero_id"]]
        strengths = ", ".join(winner.strengths)
        reasoning = (
            f"Director Marcus Hale: {winner.name} is assigned with a deterministic score of "
            f"{scored[0]['score']:.2f}. Capability match {scored[0]['capability_match']:.0f}, "
            f"hazard resistance {scored[0]['hazard_resistance']:.0f}, capacity fit "
            f"{scored[0]['capacity_fit']:.1f}, transit score {scored[0]['transit_speed']:.1f}, "
            f"and workload penalty {scored[0]['workload_penalty']:.1f}. "
            f"Relevant strengths: {strengths}."
        )
        return {"hero": winner, "scores": scored, "assignment_reasoning": reasoning}

    def set_status(self, hero: Hero) -> None:
        hero.status = "AVAILABLE" if hero.active_task_count == 0 else "EN ROUTE"

    def roster(self) -> list[dict[str, Any]]:
        return [hero.to_dict() for hero in self.heroes.values()]

    def reset(self) -> None:
        for hero in self.heroes.values():
            hero.active_task_count = 0
            hero.status = "AVAILABLE"
            hero.current_mission_ids.clear()
