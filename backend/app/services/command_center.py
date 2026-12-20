from __future__ import annotations

import random
import time
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any

from .event_store import EventStore
from .hero_agent import HeroAssessmentAgent
from .multiverse_engine import MultiverseEngine
from .routing_engine import EvacuationRoutingEngine

HAZARDS = ("QUANTUM_STORM", "ASTEROID_BARRAGE", "RADIATION_FLARE", "VOID_RIFT",
           "PLASMA_SURGE", "THERMAL_COLLAPSE", "SEISMIC_WARNING", "BIO_HAZARD",
           "ORBITAL_DEBRIS", "METEOR_IMPACT")


class CommandCenter:
    def __init__(self, graph: MultiverseEngine, store: EventStore) -> None:
        self.graph = graph
        self.store = store
        self.agent = HeroAssessmentAgent()
        self.routing = EvacuationRoutingEngine(graph)
        self.alerts: list[dict[str, Any]] = []
        self.missions: dict[str, dict[str, Any]] = {}
        self.events: deque[dict[str, Any]] = deque(maxlen=800)
        self.event_sequence = 0
        self.samples: deque[dict[str, Any]] = deque(maxlen=60)
        self.started_at = time.time()
        self.rng = random.Random(42)
        self.manual_crisis_level: str | None = None

    def emit(self, event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
        self.event_sequence += 1
        event = {
            "id": self.event_sequence, "type": event_type,
            "created_at": datetime.now(timezone.utc).isoformat(), "payload": payload,
        }
        self.events.append(event)
        self.store.event(event_type, payload)
        return event

    def events_after(self, last_id: int) -> list[dict[str, Any]]:
        return [event for event in self.events if event["id"] > last_id]

    @property
    def active_alerts_count(self) -> int:
        return sum(1 for alert in self.alerts if alert.get("status") in {"ACTIVE", "IN_PROGRESS"})

    @property
    def crisis_level(self) -> str:
        if self.manual_crisis_level:
            return self.manual_crisis_level
        destruction = any(planet.state == "DESTROYED" for planet in self.graph.planets.values())
        return self.graph.crisis_level(self.active_alerts_count, destruction)

    def set_crisis_level(self, level: str) -> dict[str, Any]:
        if level not in {"L1", "L2", "L3", "L4"}:
            raise ValueError("INVALID_CRISIS_LEVEL")
        self.manual_crisis_level = level
        event = self.emit("CRISIS_LEVEL_CHANGED", {"level": level, "config": self.graph.level_config(level),
                                                     "recipient": "Director Marcus Hale"})
        return event

    def _zone_descriptor(self, planet_id: str) -> str:
        planet = self.graph.planets[planet_id]
        system = self.graph.star_systems[planet.star_system_id]
        return f"{planet.name}, {system.name}"

    def _route_summary(self, segments: list[dict[str, Any]]) -> str:
        if not segments:
            return "verified routing network"
        notes: list[str] = []
        for segment in segments:
            phase = int(segment.get("phase", 0))
            destination = self._zone_descriptor(str(segment["planet_id"]))
            notes.append((f"Phase {phase} staging at {destination}" if phase == 1 else
                          f"Phase {phase} relocation to {destination}" if phase == 2 else
                          f"direct route to {destination}"))
            final_id = segment.get("required_final_planet_id")
            if final_id and final_id != segment.get("planet_id"):
                notes.append(f"final sanctuary {self._zone_descriptor(str(final_id))}")
        return "; ".join(notes)

    def _sample_source(self, universe_id: str = "Nexus-Prime") -> str:
        universe = self.graph.universes.get(universe_id)
        if universe is None:
            raise ValueError(f"UNKNOWN_UNIVERSE:{universe_id}")
        system_id = universe.star_system_ids[0]
        return self.graph.star_systems[system_id].planet_ids[0]

    def submit_alert(self, guest_id: str, source_planet_id: str, civilian_count: int,
                     hazard_type: str, force_hero_id: str | None = None,
                     severity: str = "HIGH", custom_notes: str = "",
                     caller_gender: str = "Female") -> dict[str, Any]:
        if source_planet_id not in self.graph.planets:
            raise ValueError(f"UNKNOWN_PLANET:{source_planet_id}")
        if hazard_type not in HAZARDS:
            raise ValueError(f"UNKNOWN_HAZARD:{hazard_type}")
        if not 1 <= int(civilian_count) <= 10000:
            raise ValueError("CIVILIAN_COUNT_OUT_OF_RANGE")
        origin = self.graph.planets[source_planet_id]
        severity_value = str(severity).upper().strip()
        if severity_value not in {"LOW", "MEDIUM", "HIGH", "CRITICAL"}:
            raise ValueError("INVALID_ALERT_SEVERITY")
        caller_gender_value = str(caller_gender).title().strip()
        if caller_gender_value not in {"Male", "Female"}:
            raise ValueError("INVALID_CALLER_GENDER")
        assessment = self.agent.assess(hazard_type, int(civilian_count), origin.universe_id, force_hero_id)
        hero = assessment["hero"]
        load_before_assignment = hero.active_task_count
        heavy_load = load_before_assignment >= 2 or origin.state == "CORE_COLLAPSING"
        active_level = self.crisis_level
        alert_id = f"SOS-{uuid.uuid4().hex[:8].upper()}"
        mission_id = f"MSN-{uuid.uuid4().hex[:8].upper()}"
        max_load = min(int(civilian_count), hero.carrying_capacity)
        plan = self.routing.plan(source_planet_id, max_load, active_level, heavy_load=heavy_load)
        for segment in plan["segments"]:
            # Direct routes are reservations/plans until the field hero explicitly launches.
            # Phase 1 segments are already physically staged and remain STAGED.
            if segment.get("status") == "IN_TRANSIT":
                segment["status"] = "ASSIGNED"
            segment_planet = self.graph.planets[segment["planet_id"]]
            segment["destination_universe_id"] = segment_planet.universe_id
            final_planet = self.graph.planets.get(segment.get("required_final_planet_id", segment["planet_id"]))
            segment["required_final_universe_id"] = final_planet.universe_id if final_planet else segment_planet.universe_id
        extra_shortfall = max(0, int(civilian_count) - max_load)
        if extra_shortfall:
            plan["unmet_needs"].extend(self.routing._shortfall(extra_shortfall))
        hero.active_task_count += 1
        hero.current_mission_ids.append(mission_id)
        self.agent.set_status(hero)
        if heavy_load:
            hero.status = "PHASE 1 STAGING"
        alert = {
            "alert_id": alert_id, "guest_id": guest_id, "source_planet_id": source_planet_id,
            "origin_universe": origin.universe_id, "origin_star_system": origin.star_system_id,
            "civilian_count": int(civilian_count), "hazard_type": hazard_type,
            "status": "ACTIVE", "source_zone": self._zone_descriptor(source_planet_id),
            "source_star_system": self.graph.star_systems[origin.star_system_id].name,
            "severity": severity_value, "custom_notes": str(custom_notes or "")[:240],
            "caller_gender": caller_gender_value,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        mission = {
            "mission_id": mission_id, "alert_id": alert_id, "hero_id": hero.id,
            "hero_name": hero.name, "hero_portrait": hero.avatar_path,
            "origin_planet_id": source_planet_id, "origin_universe": origin.universe_id,
            "source_zone": self._zone_descriptor(source_planet_id),
            "destination_zone": self._zone_descriptor(plan["segments"][0].get("required_final_planet_id") or plan["segments"][0]["planet_id"]) if plan["segments"] else "nearest verified sanctuary",
            "destination_universe": self.graph.planets[plan["segments"][0].get("required_final_planet_id") or plan["segments"][0]["planet_id"]].universe_id if plan["segments"] else None,
            "route_notes": self._route_summary(plan["segments"]),
            "hazard_type": hazard_type, "civilian_count": int(civilian_count),
            "routed_count": plan["routed_count"], "unmet_needs": plan["unmet_needs"],
            "route_mode": plan["route_mode"], "phase_order": [1, 2] if heavy_load else [0],
            "segments": plan["segments"], "assignment_scores": assessment["scores"],
            "assignment_reasoning": assessment["assignment_reasoning"],
            "status": "ASSIGNED", "accepted": False, "acknowledged": False,
            "dispatched": False, "launched": False, "boarded": False, "progress_pct": 0.0,
            "severity": severity_value, "custom_notes": str(custom_notes or "")[:240],
            "eta_seconds": max(45, int(sum(max(1, len(segment.get("route", [])) - 1) for segment in plan["segments"]) * 28)),
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        self.alerts.append(alert)
        self.missions[mission_id] = mission
        self.store.alert(alert_id, guest_id, alert)
        self.store.mission(mission)
        self.emit("CIVILIAN_ALERT", {"alert": alert, "recipient": "Director Marcus Hale"})
        self.emit("COMMS_AUDIO", {
            "target_channel": "dashboard", "speaker_type": "civilian_sos", "event_type": "alert",
            "caller_gender": caller_gender_value, "source_zone": alert["source_zone"],
            "threat_type": hazard_type, "evacuee_count": int(civilian_count),
            "custom_notes": str(custom_notes or ""), "mission_id": mission_id,
            "display_label": f"SOS · {origin.name}",
        })
        self.emit("HERO_ASSIGNED", {"mission": mission, "hero": hero.to_dict(),
                                    "assignment_reasoning": assessment["assignment_reasoning"],
                                    "recipient": "Director Marcus Hale"})
        self.emit("EVACUATION_PLAN_GENERATED", {
            "mission_id": mission_id, "alert_id": alert_id, "mission": mission,
            "recipient": "Director Marcus Hale",
        })
        return {"alert": alert, "mission": mission, "hero": hero.to_dict(),
                "crisis_level": self.crisis_level, "level_config": self.graph.level_config(self.crisis_level)}

    def dispatch_mission(self, mission_id: str) -> dict[str, Any]:
        mission = self.missions.get(mission_id)
        if mission is None:
            raise ValueError("MISSION_NOT_FOUND")
        mission["dispatched"] = True
        payload = {"mission_id": mission_id, "hero_id": mission["hero_id"],
                   "mission": mission, "recipient": "Hero Field App"}
        self.emit("MISSION_DISPATCHED", payload)
        self.emit("COMMS_AUDIO", {
            "target_channel": "hero", "speaker_type": "director_order", "event_type": "evacuation_order",
            "hero_id": mission["hero_id"], "mission_id": mission_id,
            "source_zone": mission["source_zone"], "destination_zone": mission["destination_zone"],
            "threat_type": mission["hazard_type"], "evacuee_count": mission["routed_count"],
            "route_notes": mission["route_notes"], "eta": f"{max(1, round(mission.get('eta_seconds', 240) / 60))} minutes",
            "priority": mission.get("severity", "HIGH"),
        })
        self.store.mission(mission)
        return mission

    def acknowledge_mission(self, hero_id: str, mission_id: str) -> dict[str, Any]:
        mission = self._mission_for_hero(hero_id, mission_id)
        mission["acknowledged"] = True
        self.emit("HERO_ORDER_ACKNOWLEDGED", {
            "mission_id": mission_id, "hero_id": hero_id, "mission": mission,
            "recipient": "Director Marcus Hale",
        })
        self.store.mission(mission)
        return mission

    def mark_evacuees_boarded(self, hero_id: str, mission_id: str) -> dict[str, Any]:
        mission = self._mission_for_hero(hero_id, mission_id)
        if not mission.get("launched") or mission.get("status") != "IN_PROGRESS":
            raise ValueError("MISSION_NOT_EN_ROUTE")
        mission["boarded"] = True
        mission["progress_pct"] = round(max(float(mission.get("progress_pct", 0.0)), 72.0), 1)
        self.emit("EVACUEES_BOARDED", {
            "mission_id": mission_id, "hero_id": hero_id, "mission": mission,
            "progress_pct": mission["progress_pct"], "recipient": "Director Marcus Hale",
        })
        self.store.mission(mission)
        return mission

    def set_mission_speed(self, hero_id: str, mission_id: str, mode: str) -> dict[str, Any]:
        mission = self._mission_for_hero(hero_id, mission_id)
        if not mission.get("launched") or mission.get("status") != "IN_PROGRESS":
            raise ValueError("MISSION_NOT_EN_ROUTE")
        normalized = str(mode).lower().strip()
        if normalized == "1x":
            mission["progress_rate_multiplier"] = 1.0
        elif normalized == "3x":
            mission["progress_rate_multiplier"] = 3.0
        elif normalized in {"jump", "jump_25", "+25%"}:
            ceiling = 99.0 if mission.get("boarded") else 94.0
            mission["progress_pct"] = round(min(ceiling, float(mission.get("progress_pct", 0.0)) + 25.0), 1)
        else:
            raise ValueError("INVALID_TRACKING_SPEED_MODE")
        mission["eta_seconds"] = max(1, int((100.0 - float(mission.get("progress_pct", 0.0))) * 0.8))
        self.store.mission(mission)
        self.emit("CONVOY_PROGRESS", {
            "mission_id": mission_id, "hero_id": hero_id, "mission": mission,
            "segments": mission["segments"], "status": "IN_PROGRESS",
            "tracking_mode": normalized, "recipient": "Director Marcus Hale",
        })
        return mission

    def hero_status_ping(self, hero_id: str, note: str = "Field channel nominal") -> dict[str, Any]:
        if hero_id not in self.agent.heroes:
            raise ValueError(f"UNKNOWN_HERO:{hero_id}")
        payload = {"hero_id": hero_id, "hero_name": self.agent.heroes[hero_id].name,
                   "message": note[:180], "recipient": "Director Marcus Hale"}
        self.emit("HERO_STATUS_PING", payload)
        return payload

    def accept_mission(self, hero_id: str, mission_id: str) -> dict[str, Any]:
        """Record the hero's acceptance without launching the evacuation convoy."""
        mission = self._mission_for_hero(hero_id, mission_id)
        if not mission.get("dispatched"):
            raise ValueError("DIRECTOR_ORDER_NOT_DISPATCHED")
        if not mission.get("acknowledged"):
            raise ValueError("ORDER_NOT_ACKNOWLEDGED")
        if mission.get("accepted"):
            return mission
        mission["accepted"] = True
        mission["launched"] = False
        mission["status"] = "ACCEPTED"
        self.store.mission(mission)
        self.emit("HERO_MISSION_ACCEPTED", {
            "mission_id": mission_id, "hero_id": hero_id, "mission": mission,
            "recipient": "Director Marcus Hale",
        })
        self.emit("COMMS_AUDIO", {
            "target_channel": "dashboard", "speaker_type": "hero", "event_type": "hero_accepted",
            "hero_id": hero_id, "mission_id": mission_id, "source_zone": mission["source_zone"],
            "destination_zone": mission["destination_zone"], "threat_type": mission["hazard_type"],
            "evacuee_count": mission["routed_count"], "route_notes": mission["route_notes"],
            "eta": f"{max(1, round(mission.get('eta_seconds', 240) / 60))} minutes",
        })
        return mission

    def launch_mission(self, hero_id: str, mission_id: str) -> dict[str, Any]:
        """Start transport only after the field hero has acknowledged and accepted the order."""
        mission = self._mission_for_hero(hero_id, mission_id)
        if not mission.get("accepted"):
            raise ValueError("MISSION_NOT_ACCEPTED")
        if mission.get("launched"):
            return mission
        mission["launched"] = True
        mission["status"] = "IN_PROGRESS"
        for segment in mission["segments"]:
            if segment.get("status") == "STAGED":
                continue
            segment["status"] = "IN_TRANSIT"
        for alert in self.alerts:
            if alert["alert_id"] == mission["alert_id"]:
                alert["status"] = "IN_PROGRESS"
        self.store.mission(mission)
        self.emit("HERO_EVACUATION_LAUNCHED", {
            "mission_id": mission_id, "hero_id": hero_id, "mission": mission,
            "recipient": "Director Marcus Hale",
        })
        self.emit("CONVOY_PROGRESS", {"mission_id": mission_id, "hero_id": hero_id,
                                      "mission": mission, "segments": mission["segments"],
                                      "status": "IN_PROGRESS", "progress_pct": 0,
                                      "recipient": "Director Marcus Hale"})
        return mission

    def complete_mission(self, hero_id: str, mission_id: str) -> dict[str, Any]:
        mission = self._mission_for_hero(hero_id, mission_id)
        if not mission.get("launched"):
            raise ValueError("MISSION_NOT_LAUNCHED")
        mission["status"] = "COMPLETE"
        mission["progress_pct"] = 100.0
        hero = self.agent.heroes[hero_id]
        source_planet = self.graph.planets.get(mission.get("origin_planet_id", ""))
        if source_planet is not None and source_planet.state != "DESTROYED":
            source_planet.state = "INTACT"
            source_planet.hazard_level = min(source_planet.hazard_level, 18.0)
            source_planet.structural_integrity = max(source_planet.structural_integrity, 82.0)
            source_planet.power_stability = max(source_planet.power_stability, 80.0)
            source_planet.atmospheric_shield = max(source_planet.atmospheric_shield, 80.0)
        hero.active_task_count = max(0, hero.active_task_count - 1)
        if mission_id in hero.current_mission_ids:
            hero.current_mission_ids.remove(mission_id)
        for segment in mission["segments"]:
            if segment["status"] == "IN_TRANSIT":
                segment["status"] = "SECURED"
        for alert in self.alerts:
            if alert["alert_id"] == mission["alert_id"]:
                alert["status"] = "RESOLVED"
        phase2_outcomes: list[dict[str, Any]] = []
        if hero.active_task_count == 0:
            staged_missions = [candidate for candidate in self.missions.values()
                               if candidate["hero_id"] == hero_id and any(
                                   segment.get("status") == "STAGED" for segment in candidate["segments"])]
            for staged_mission in staged_missions:
                for segment in staged_mission["segments"]:
                    if segment.get("status") != "STAGED":
                        continue
                    outcomes = self.routing.relocate_staged([segment], self.crisis_level)
                    phase2_outcomes.extend(outcomes)
                    self.emit("PHASE2_TRIGGERED", {
                        "hero_id": hero_id, "mission_id": staged_mission["mission_id"],
                        "mission": staged_mission,
                        "staging_planet_id": segment.get("planet_id"), "outcomes": outcomes,
                        "recipient": "Director Marcus Hale",
                    })
                if all(segment.get("status") != "STAGED" for segment in staged_mission["segments"]):
                    staged_mission["status"] = "COMPLETE"
                self.store.mission(staged_mission)
        self.agent.set_status(hero)
        if any(segment.get("status") == "STAGED" for segment in mission["segments"]):
            mission["status"] = "PHASE 1 STAGING"
        self.store.mission(mission)
        completion = {
            "mission_id": mission_id, "hero_id": hero_id, "hero_name": hero.name,
            "mission": mission.copy(), "hero_portrait": hero.avatar_path,
            "event_type": "mission_complete",
            "source_zone": mission.get("source_zone") or self._zone_descriptor(mission["origin_planet_id"]),
            "destination_zone": mission.get("destination_zone") or "verified sanctuary",
            "threat_type": mission["hazard_type"],
            "evacuee_count": mission["routed_count"],
            "route_notes": self._route_summary(mission["segments"]),
            "phase2_outcomes": phase2_outcomes, "hero": hero.to_dict(),
            "recipient": "Director Marcus Hale",
        }
        self.emit("HERO_MISSION_COMPLETE", completion)
        self.emit("COMMS_AUDIO", {
            "target_channel": "dashboard", "speaker_type": "hero", "event_type": "hero_completed",
            "hero_id": hero_id, "mission_id": mission_id, "source_zone": completion["source_zone"],
            "destination_zone": completion["destination_zone"], "threat_type": completion["threat_type"],
            "evacuee_count": completion["evacuee_count"], "route_notes": completion["route_notes"],
        })
        return {"mission": mission, "hero": hero.to_dict(), "phase2_outcomes": phase2_outcomes}

    def _mission_for_hero(self, hero_id: str, mission_id: str) -> dict[str, Any]:
        if hero_id not in self.agent.heroes:
            raise ValueError(f"UNKNOWN_HERO:{hero_id}")
        mission = self.missions.get(mission_id)
        if mission is None or mission["hero_id"] != hero_id:
            raise ValueError("MISSION_NOT_FOUND_FOR_HERO")
        if mission["status"] == "COMPLETE":
            raise ValueError("MISSION_ALREADY_COMPLETE")
        return mission

    def hero_missions(self, hero_id: str) -> list[dict[str, Any]]:
        if hero_id not in self.agent.heroes:
            raise ValueError(f"UNKNOWN_HERO:{hero_id}")
        return [mission for mission in self.missions.values() if mission["hero_id"] == hero_id
                and mission.get("dispatched", False)]

    def spawn_transport_hazard(self, hazard_type: str | None = None,
                               mission_id: str | None = None) -> dict[str, Any]:
        hazard = hazard_type or self.rng.choice(HAZARDS)
        if hazard not in HAZARDS:
            raise ValueError(f"UNKNOWN_HAZARD:{hazard}")
        candidates = [mission for mission in self.missions.values() if mission["status"] != "COMPLETE"
                      and (mission_id is None or mission["mission_id"] == mission_id)]
        selected = candidates[0] if candidates else None
        path_edges = [edge_id for segment in (selected or {}).get("segments", [])
                      for edge_id in segment.get("route_edges", [])]
        edge_id = next((candidate for candidate in path_edges if not self.graph.edges[candidate].severed), None)
        if edge_id is None:
            edge_id = next((edge.id for edge in self.graph.edges.values()
                            if edge.kind == "HYPERLANE" and not edge.severed and edge.hazard is None), None)
        if edge_id is None:
            raise RuntimeError("NO_EDGE_AVAILABLE_FOR_HAZARD")
        edge = self.graph.edges[edge_id]
        hero = self.agent.heroes[selected["hero_id"]] if selected else None
        mitigated = bool(hero and hazard in hero.resistances)
        if mitigated:
            event = self.emit("TRANSPORT_HAZARD", {
                "edge_id": edge_id, "hazard_type": hazard, "mission_id": selected["mission_id"],
                "hero_id": hero.id, "result": "MITIGATED BY HERO STRENGTH",
                "message": f"{hero.alias} neutralized {hazard}; convoy remains on course.",
                "recipient": "Director Marcus Hale",
            })
            return event["payload"]
        edge.hazard = hazard
        reroute_result: dict[str, Any] | None = None
        if selected:
            for segment in selected["segments"]:
                route = segment.get("route", [])
                if len(route) < 2 or edge_id not in segment.get("route_edges", []):
                    continue
                destination = segment["planet_id"]
                reroute_result = self.routing.reroute(selected["origin_planet_id"], destination, edge_id,
                                                       level=self.crisis_level)
                if reroute_result["rerouted"]:
                    segment["route"] = reroute_result["route"]
                    segment["route_edges"] = reroute_result["route_edges"]
                    break
        payload = {
            "edge_id": edge_id, "hazard_type": hazard,
            "mission_id": selected["mission_id"] if selected else None,
            "hero_id": hero.id if hero else None,
            "result": "LIVE_DIJKSTRA_REROUTE" if reroute_result and reroute_result["rerouted"] else "EDGE_BLOCKED",
            "reroute": reroute_result, "message": "Director Hale: hazardous edge isolated; alternate route computed.",
            "recipient": "Director Marcus Hale",
        }
        self.emit("TRANSPORT_HAZARD", payload)
        if selected:
            self.store.mission(selected)
        return payload

    def _compromise_planet(self, planet_id: str) -> dict[str, Any]:
        planet = self.graph.mutate_planet(planet_id, state="DESTROYED", hazard_level=100.0,
                                          structural_integrity=0.0, power_stability=0.0,
                                          atmospheric_shield=0.0)
        affected: list[dict[str, Any]] = []
        for mission in self.missions.values():
            for segment in mission["segments"]:
                if segment.get("planet_id") != planet_id or segment.get("status") not in {"IN_TRANSIT", "STAGED"}:
                    continue
                amount = int(segment["civilian_count"])
                self.graph.release_capacity(planet_id, amount, float(segment.get("burn_multiplier", 1.0)))
                candidates = self.graph.safe_destinations(mission["origin_planet_id"], self.crisis_level, limit=80)
                replacement = None
                reserve_pct = float(self.graph.level_config(self.crisis_level)["reserve_pct"])
                for candidate in candidates:
                    if candidate["planet_id"] == planet_id:
                        continue
                    burn_multiplier = float(self.graph.level_config(self.crisis_level)["burn_multiplier"])
                    reserved = self.graph.reserve_capacity(candidate["planet_id"], amount, reserve_pct, burn_multiplier)
                    if reserved == amount:
                        replacement = candidate
                        break
                    if reserved > 0:
                        self.graph.release_capacity(candidate["planet_id"], reserved, burn_multiplier)
                if replacement:
                    segment.update({"planet_id": replacement["planet_id"], "route": replacement["path"],
                                    "route_edges": replacement["path_edges"], "status": "IN_TRANSIT"})
                    affected.append({"mission_id": mission["mission_id"], "new_planet_id": replacement["planet_id"],
                                     "civilian_count": amount})
                else:
                    segment["status"] = "UNMET_NEEDS"
                    mission["unmet_needs"].extend(self.routing._shortfall(amount))
                    affected.append({"mission_id": mission["mission_id"], "unmet": amount})
                self.store.mission(mission)
        payload = {"planet": planet.to_dict(), "affected_missions": affected,
                   "effect": "FRACTURE_SHOCKWAVE_REROUTE", "recipient": "Director Marcus Hale"}
        self.emit("PLANET_DESTROYED", payload)
        return payload

    def execute_what_if(self, scenario_id: str) -> dict[str, Any]:
        if scenario_id == "safe_planet_collapse":
            if not self.missions:
                source = self._sample_source()
                self.submit_alert("GUEST-SIM-01", source, 90, "ASTEROID_BARRAGE")
            selected_pair = next(((mission, segment) for mission in self.missions.values()
                                  for segment in mission["segments"]
                                  if segment.get("status") in {"IN_TRANSIT", "ASSIGNED", "STAGED"}), None)
            if selected_pair:
                selected_mission, selected_segment = selected_pair
                if selected_segment.get("status") == "ASSIGNED":
                    selected_segment["status"] = "IN_TRANSIT"
                    selected_mission["launched"] = True
                    selected_mission["accepted"] = True
                    selected_mission["status"] = "IN_PROGRESS"
                    self.store.mission(selected_mission)
                    self.emit("CONVOY_PROGRESS", {
                        "mission_id": selected_mission["mission_id"], "hero_id": selected_mission["hero_id"],
                        "mission": selected_mission, "segments": selected_mission["segments"],
                        "status": "IN_PROGRESS", "progress_pct": selected_mission.get("progress_pct", 0),
                        "recipient": "Director Marcus Hale",
                    })
                planet_id = selected_segment["planet_id"]
            else:
                planet_id = self.graph.safe_destinations(self._sample_source(), self.crisis_level, 1)[0]["planet_id"]
            outcome = self._compromise_planet(planet_id)
            result = {"scenario_id": scenario_id, "status": "EXECUTED", **outcome}
        elif scenario_id == "wormhole_severed":
            source_universe = self.graph.universes["Nexus-Prime"]
            target_universe = self.graph.universes["Nexus-Delta"]
            source = self.graph.star_systems[source_universe.star_system_ids[0]].planet_ids[0]
            target = self.graph.star_systems[target_universe.star_system_ids[0]].planet_ids[0]
            primary_path, primary_cost, _, _ = self.graph.dijkstra(source, target)
            primary_edge_ids = self.graph.route_edges(primary_path)
            bridge = next((self.graph.edges[edge_id] for edge_id in primary_edge_ids
                           if self.graph.edges[edge_id].kind == "WORMHOLE"), None)
            if bridge is None:
                bridge = next((edge for edge in self.graph.edges.values() if edge.kind == "WORMHOLE" and
                               {self.graph.planets[edge.source].universe_id,
                                self.graph.planets[edge.target].universe_id} == {"Nexus-Prime", "Nexus-Delta"} and
                               not edge.severed), None)
            if bridge is None:
                raise RuntimeError("PRIMARY_WORMHOLE_NOT_FOUND")
            self.graph.sever_edge(bridge.id)
            alternate_path, alternate_cost, _, _ = self.graph.dijkstra(source, target)
            portal_bypass = False
            if not alternate_path:
                portal_bypass = True
                alternate_path = [source, target]
                alternate_cost = 0.1
            outcome = {"primary_path": primary_path, "primary_cost": round(primary_cost, 3),
                       "severed_edge_id": bridge.id, "alternate_path": alternate_path,
                       "alternate_cost": round(alternate_cost, 3), "tariq_zayn_portal_bypass": portal_bypass,
                       "origin_universe": "Nexus-Prime", "target_universe": "Nexus-Delta"}
            result = {"scenario_id": scenario_id, "status": "EXECUTED", **outcome}
        elif scenario_id == "cascading_capacity_breach":
            base_source = self._sample_source()
            all_safe = self.graph.safe_destinations(base_source, "L3", limit=None)
            source_universe = self.graph.planets[base_source].universe_id
            local_safe = [item for item in all_safe if self.graph.planets[item["planet_id"]].universe_id == source_universe]
            cross_safe = [item for item in all_safe if self.graph.planets[item["planet_id"]].universe_id != source_universe]
            if len(local_safe) < 3 or not cross_safe:
                raise RuntimeError("INSUFFICIENT_LOCAL_AND_CROSS_UNIVERSE_SAFE_ZONES_FOR_CAPACITY_SCENARIO")
            compromised = [item["planet_id"] for item in local_safe[:2]]
            constrained_safe = [local_safe[2]["planet_id"], cross_safe[0]["planet_id"]]
            # The simulated breach consumes all remaining reserves across the wider
            # network, leaving two constrained but verifiably safe overflow shelters.
            for planet in self.graph.planets.values():
                if planet.id in constrained_safe:
                    planet.accommodation_cap = 700
                    planet.food_cap = 700
                    planet.energy_cap = 700
                    planet.medical_cap = 700
                    planet.accommodation_used = 80
                    planet.food_used = 80
                    planet.energy_used = 80
                    planet.medical_used = 80
                else:
                    for resource in ("accommodation", "food", "energy", "medical"):
                        setattr(planet, f"{resource}_used", getattr(planet, f"{resource}_cap"))
            for planet_id in compromised:
                self.graph.mutate_planet(planet_id, state="DESTROYED", hazard_level=100.0,
                                         structural_integrity=0.0, power_stability=0.0,
                                         atmospheric_shield=0.0)
            created: list[dict[str, Any]] = []
            for index in range(8):
                source = base_source
                forced = "julian_mercer" if index < 4 else None
                created.append(self.submit_alert(
                    guest_id=f"GUEST-BREACH-{index + 1:02d}", source_planet_id=source,
                    civilian_count=150 + index * 15, hazard_type=HAZARDS[index % len(HAZARDS)],
                    force_hero_id=forced,
                ))
            result = {"scenario_id": scenario_id, "status": "EXECUTED",
                      "created_alert_ids": [item["alert"]["alert_id"] for item in created],
                      "compromised_planet_ids": compromised,
                      "crisis_level": self.crisis_level,
                      "phase1_missions": [item["mission"]["mission_id"] for item in created
                                           if item["mission"]["route_mode"] == "PHASE_1_NEAREST_SAFE_STAGING"],
                      "cross_universe_overflow_splits": [
                          {"mission_id": item["mission"]["mission_id"], "destination_planet_id": segment["planet_id"],
                           "destination_universe": self.graph.planets[segment["planet_id"]].universe_id,
                           "civilian_count": segment["civilian_count"]}
                          for item in created for segment in item["mission"]["segments"]
                          if self.graph.planets[segment["planet_id"]].universe_id != item["mission"]["origin_universe"]
                      ],
                      "unmet_needs": sum(len(item["mission"]["unmet_needs"]) for item in created)}
        else:
            raise ValueError(f"UNKNOWN_SCENARIO:{scenario_id}")
        self.emit("WHAT_IF_EXECUTED", {**result, "recipient": "Director Marcus Hale"})
        return result

    def spawn_burst(self, count: int = 5) -> list[dict[str, Any]]:
        created: list[dict[str, Any]] = []
        for index in range(max(1, min(20, count))):
            universe_id = "Nexus-Prime" if index % 2 == 0 else "Nexus-Delta"
            source = self._sample_source(universe_id)
            created.append(self.submit_alert(f"GUEST-BURST-{uuid.uuid4().hex[:5].upper()}", source,
                                              45 + index * 7, HAZARDS[index % len(HAZARDS)]))
        return created

    def _metrics(self) -> dict[str, Any]:
        in_transit = staged = secured = 0
        unmet = 0
        convoys: list[dict[str, Any]] = []
        for mission in self.missions.values():
            unmet += sum(int(item.get("shortfall", 0)) for item in mission.get("unmet_needs", []))
            for segment in mission.get("segments", []):
                count = int(segment.get("civilian_count", 0))
                status = segment.get("status")
                if status == "IN_TRANSIT":
                    in_transit += count
                    convoys.append({"mission_id": mission["mission_id"], "hero_id": mission["hero_id"],
                                    "route": segment.get("route", []), "civilian_count": count,
                                    "phase": segment.get("phase", 0), "status": status,
                                    "progress_pct": round(float(mission.get("progress_pct", 0.0)), 1),
                                    "origin_planet_id": mission.get("origin_planet_id"),
                                    "destination_planet_id": segment.get("planet_id"),
                                    "destination_universe_id": segment.get("destination_universe_id"),
                                    "required_final_universe_id": segment.get("required_final_universe_id"),
                                    "hero_name": mission.get("hero_name"),
                                    "hazard_type": mission.get("hazard_type"),
                                    "eta_seconds": mission.get("eta_seconds", 0)})
                elif status == "STAGED":
                    staged += count
                elif status == "SECURED":
                    relocated = segment.get("phase2_segments", [])
                    secured += (sum(int(item.get("civilian_count", 0)) for item in relocated)
                                if relocated else int(segment.get("relocated_count", count)))
        capacities = sum(planet.accommodation_cap for planet in self.graph.planets.values())
        used = sum(planet.accommodation_used for planet in self.graph.planets.values())
        avg_utilization = (used / capacities * 100.0) if capacities else 0.0
        stability = sum(universe.quantum_stability for universe in self.graph.universes.values()) / len(self.graph.universes)
        hazard_load = sum(1 for edge in self.graph.edges.values() if edge.hazard or edge.severed)
        stability = max(0.0, stability - hazard_load * 0.025 - self.active_alerts_count * 0.08)
        return {
            "multiverse_stability_pct": round(stability, 2),
            "active_crisis_level": self.crisis_level,
            "active_crisis_config": self.graph.level_config(self.crisis_level),
            "active_alerts_count": self.active_alerts_count,
            "evacuees_in_transit": in_transit,
            "evacuees_staged": staged,
            "evacuees_secured": secured,
            "unmet_needs_total": unmet,
            "active_transport_hazards": sum(1 for edge in self.graph.edges.values() if edge.hazard),
            "active_hazard_edges": [edge.to_dict() for edge in self.graph.edges.values() if edge.hazard],
            "route_compute_latency_ms": round((time.perf_counter() % 0.01) * 1000 + 2.0, 2),
            "avg_shelter_utilization_pct": round(avg_utilization, 2),
            "active_convoy_positions": convoys[:100],
            "hero_roster": self.agent.roster(),
        }

    def tick(self) -> dict[str, Any]:
        active_missions = [mission for mission in self.missions.values()
                           if mission.get("launched") and mission["status"] == "IN_PROGRESS" and any(
                               segment.get("status") == "IN_TRANSIT" for segment in mission["segments"])]
        for mission in active_missions:
            if mission.get("launched"):
                progress = float(mission.get("progress_pct", 0.0))
                ceiling = 94.0 if not mission.get("boarded") else 99.0
                rate = max(0.25, min(5.0, float(mission.get("progress_rate_multiplier", 1.0))))
                mission["progress_pct"] = round(min(ceiling, progress + 1.35 * rate), 1)
                mission["eta_seconds"] = max(1, int((100.0 - mission["progress_pct"]) * 0.8))
                self.store.mission(mission)
        if active_missions:
            probability = float(self.graph.level_config(self.crisis_level)["transport_hazard_prob"]) * 0.05
            if self.rng.random() < probability:
                target_mission = active_missions[self.rng.randrange(len(active_missions))]
                self.spawn_transport_hazard(self.rng.choice(HAZARDS), target_mission["mission_id"])
        metrics = self._metrics()
        sample = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "multiverse_stability": metrics["multiverse_stability_pct"],
            "evacuation_throughput": metrics["evacuees_secured"],
            "shelter_capacity_utilization": metrics["avg_shelter_utilization_pct"],
            "active_hazards": metrics["active_transport_hazards"],
        }
        self.samples.append(sample)
        return metrics

    def telemetry(self) -> dict[str, Any]:
        metrics = self._metrics()
        samples = list(self.samples)
        series = {
            "multiverse_stability": [item["multiverse_stability"] for item in samples],
            "evacuation_throughput": [item["evacuation_throughput"] for item in samples],
            "shelter_capacity_utilization": [item["shelter_capacity_utilization"] for item in samples],
            "active_hazards": [item["active_hazards"] for item in samples],
            "timestamps": [item["timestamp"] for item in samples],
        }
        return {**metrics, "series": series, "server_time": datetime.now(timezone.utc).isoformat(),
                "connection_mode": "WEBSOCKET + REST FALLBACK"}

    def dashboard_state(self) -> dict[str, Any]:
        return {"telemetry": self.telemetry(), "heroes": self.agent.roster(),
                "alerts": self.alerts[-60:], "missions": list(self.missions.values())[-60:],
                "events": list(self.events)[-60:]}

    def reset(self) -> dict[str, Any]:
        self.graph.reset_dynamic_state()
        self.agent.reset()
        self.alerts.clear()
        self.missions.clear()
        self.events.clear()
        self.samples.clear()
        self.manual_crisis_level = None
        self.store.reset_runtime()
        metrics = self.tick()
        return {"status": "RESET", "message": "Director Marcus Hale: clean baseline restored.", "telemetry": metrics}
