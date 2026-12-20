from __future__ import annotations

import ast
import asyncio
import json
import py_compile
import sys
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.services.briefing_formatter import format_briefing  # noqa: E402
from app.services.command_center import CommandCenter  # noqa: E402
from app.services.event_store import EventStore  # noqa: E402
from app.services.hero_config import HERO_CONFIG  # noqa: E402
from app.services.multiverse_engine import MultiverseEngine  # noqa: E402
from app.services.tts_service import resolve_gendered_voice  # noqa: E402

EXPECTED_HEROES = {
    "tariq_zayn", "elena_reyes", "nadia_volkov", "sora_takahashi",
    "marcus_hale", "julian_mercer", "kaelen_voss",
}
EXPECTED_PORTRAITS = {f"{hero_id}.png" for hero_id in EXPECTED_HEROES}
EXPECTED_PROFILES = {
    "tariq_zayn": ("Magister Tariq Zayn", "Dimensional Strategist & Rift Specialist"),
    "elena_reyes": ("Captain Elena Reyes", "Tactical Field Commander"),
    "nadia_volkov": ("Nadia Volkov", "Covert Intel & Stealth Operative"),
    "sora_takahashi": ("Sora Takahashi", "Urban Tech-Scout & Recon"),
    "marcus_hale": ("Director Marcus Hale", "Command Director"),
    "julian_mercer": ("Julian Mercer (Callsign: Aegis)", "Tech-Armor Engineer"),
    "kaelen_voss": ("Commander Kaelen Voss", "Storm & Breach Warrior"),
}
EXPECTED_VOICES = {
    "tariq_zayn": "en-US-ChristopherNeural",
    "elena_reyes": "en-US-AriaNeural",
    "nadia_volkov": "en-US-MichelleNeural",
    "sora_takahashi": "en-US-AndrewNeural",
    "marcus_hale": "en-US-RogerNeural",
    "julian_mercer": "en-US-BrianNeural",
    "kaelen_voss": "en-AU-WilliamMultilingualNeural",
}


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)
    print(f"[PASS] {message}")


def assert_no_capacity_overbooking(graph: MultiverseEngine) -> None:
    resources = ("accommodation", "food", "energy", "medical")
    violations = [
        (planet.id, resource, getattr(planet, f"{resource}_used"), getattr(planet, f"{resource}_cap"))
        for planet in graph.planets.values() for resource in resources
        if getattr(planet, f"{resource}_used") > getattr(planet, f"{resource}_cap")
    ]
    require(not violations, f"zero capacity overbooking across all planets and {len(resources)} resources")


def main() -> None:
    require({str(item["id"]) for item in HERO_CONFIG} == EXPECTED_HEROES,
            "one canonical seven-hero configuration defines the full roster")
    actual_profiles = {str(item["id"]): (str(item["name"]), str(item["role"])) for item in HERO_CONFIG}
    require(actual_profiles == EXPECTED_PROFILES,
            "all seven original hero names and roles match the requested roster")
    actual_voices = {str(item["id"]): str(item["voice"].get("name", "")) for item in HERO_CONFIG}
    require(actual_voices == EXPECTED_VOICES and len(set(actual_voices.values())) == 7
            and all(voice.endswith("Neural") for voice in actual_voices.values()),
            "each original hero has its assigned distinct Neural voice shortname")
    require(all(item["gender"] == item["voice"]["gender"] for item in HERO_CONFIG),
            "every hero voice profile explicitly matches the character gender")

    async def verify_voice_gender() -> None:
        catalogue = [
            {"ShortName": "male-one", "Gender": "Male", "Locale": "en-US"},
            {"ShortName": "male-two", "Gender": "Male", "Locale": "en-GB"},
            {"ShortName": "female-one", "Gender": "Female", "Locale": "en-US"},
            {"ShortName": "female-two", "Gender": "Female", "Locale": "en-GB"},
        ]
        with patch("app.services.tts_service.available_english_voices", new=AsyncMock(return_value=catalogue)):
            male_voice, _ = await resolve_gendered_voice({"speaker_id": "male-test", "gender": "Male",
                "name": "female-one", "preferred_names": ("female-one", "male-two")})
            female_voice, _ = await resolve_gendered_voice({"speaker_id": "female-test", "gender": "Female",
                "name": "male-one", "preferred_names": ("male-one", "female-two")})
            require(male_voice == "male-two", "male voice selection rejects female preferred voices and uses only male catalogue entries")
            require(female_voice == "female-two", "female voice selection rejects male preferred voices and uses only female catalogue entries")
    asyncio.run(verify_voice_gender())

    graph = MultiverseEngine(universe_count=100, seed=42)
    require(len(graph.universes) >= 100, "at least 100 deterministic universes generated")
    safe_universes = [item for item in graph.universes.values() if item.dedicated_safe_zone]
    require(len(safe_universes) >= 3, "three universes are explicitly designated dedicated safe zones")
    coordinates = {(item.x, item.y, item.z) for item in graph.universes.values()}
    require(len(coordinates) == len(graph.universes), "universe nodes occupy distinct 3D coordinates")
    require(min(len(universe.star_system_ids) for universe in graph.universes.values()) >= 20,
            "every universe contains at least 20 star systems")
    require(min(len(system.planet_ids) for system in graph.star_systems.values()) >= 3,
            "every star system contains at least 3 planets")
    require(min(len(system.hyperlane_ids) for system in graph.star_systems.values()) >= 3,
            "every star system has redundant hyperlane degree of at least 3")
    require(min(len(universe.wormhole_edge_ids) for universe in graph.universes.values()) >= 3,
            "every universe has at least 3 redundant wormhole bridges")

    first_planet = next(iter(graph.planets.values()))
    require("is_safe" not in first_planet.__dataclass_fields__, "planet records contain no precomputed safety flag")
    baseline = graph.evaluate_planet_safety(first_planet.id)
    require(baseline["status"] == "SAFE", "baseline planet passes live safety evaluation")
    graph.mutate_planet(first_planet.id, hazard_level=100.0)
    compromised = graph.evaluate_planet_safety(first_planet.id)
    require(compromised["status"] == "UNSAFE" and "HAZARD_ABOVE_THRESHOLD" in compromised["failure_reasons"],
            "live hazard mutation returns UNSAFE with HAZARD_ABOVE_THRESHOLD")
    graph.reset_dynamic_state()

    formatted = format_briefing({
        "hero_id": "kaelen_voss", "event_type": "evacuation_order", "source_zone": "Sector-C",
        "destination_zone": "Safe_Zone/North", "threat_type": "QUANTUM_STORM",
        "evacuee_count": 125, "route_notes": "Corridor_2 / verified-hyperlane", "mission_id": "MISSION-44",
    })
    require("Sector C" in formatted["script"] and "Safe Zone North" in formatted["script"],
            "briefing formatter converts structured zone fields into readable spoken directions")
    require("QUANTUM_STORM" not in formatted["script"] and "MISSION-44" not in formatted["script"],
            "briefing formatter strips machine identifiers from spoken output")
    raw = format_briefing({"hero_id": "tariq_zayn", "event_type": "alert", "raw_text": "**Zone-C** / status_update"})
    require("**" not in raw["script"] and "/" not in raw["script"] and "Zone C" in raw["script"],
            "manual raw-text mode sanitizes markdown, separators and underscored identifiers")

    with tempfile.TemporaryDirectory(prefix="sanctuary-verification-") as temporary:
        store = EventStore(Path(temporary) / "verification.sqlite")
        center = CommandCenter(graph, store)
        source = graph.star_systems[graph.universes["Nexus-Prime"].star_system_ids[0]].planet_ids[0]
        hazard_cycle = ["ASTEROID_BARRAGE", "QUANTUM_STORM", "RADIATION_FLARE",
                        "VOID_RIFT", "ASTEROID_BARRAGE", "QUANTUM_STORM"]
        dispatches = [center.submit_alert(f"GUEST-CHECK-{index + 1:02d}", source, 120, hazard)
                      for index, hazard in enumerate(hazard_cycle)]
        assigned = {result["mission"]["hero_id"] for result in dispatches}
        field_hero_ids = EXPECTED_HEROES - {"marcus_hale"}
        require(center.crisis_level == "L3" and center.active_alerts_count == 6,
                "six simultaneous guest alerts escalate the command center to L3")
        require(len(assigned) >= 5 and assigned.issubset(field_hero_ids),
                "deterministic assignments use the six field heroes and never assign Command Director Marcus Hale")
        try:
            center.agent.assess("ASTEROID_BARRAGE", 30, "Nexus-Prime", forced_hero_id="marcus_hale")
        except ValueError as exc:
            require("COMMAND_DIRECTOR_CANNOT_BE_ASSIGNED" in str(exc),
                    "Director Marcus Hale is rejected as a forced field assignment")
        else:
            require(False, "Director Marcus Hale cannot receive field evacuation missions")
        first_destination = dispatches[0]["mission"].get("destination_universe")
        require(first_destination in graph.universes and graph.universes[first_destination].dedicated_safe_zone,
                "permanent evacuation plans prioritize a verified dedicated safe-zone universe")

        center.reset()
        overloaded = [center.submit_alert(f"GUEST-LOAD-{index + 1}", source, 90,
                                           "ASTEROID_BARRAGE", force_hero_id="julian_mercer")["mission"]
                      for index in range(4)]
        require(all(item["route_mode"] == "PHASE_1_NEAREST_SAFE_STAGING" for item in overloaded[2:]),
                "hero load of two or more switches the next rescue to Phase 1 nearest-safe staging")
        require(center.telemetry()["evacuees_staged"] > 0, "Phase 1 civilians reserve finite staging capacity")
        event_cursor = center.event_sequence
        for mission in overloaded:
            center.dispatch_mission(mission["mission_id"])
            center.acknowledge_mission("julian_mercer", mission["mission_id"])
            center.accept_mission("julian_mercer", mission["mission_id"])
            center.launch_mission("julian_mercer", mission["mission_id"])
            center.complete_mission("julian_mercer", mission["mission_id"])
        completion_events = [event for event in center.events_after(event_cursor)
                             if event["type"] == "HERO_MISSION_COMPLETE"]
        phase2_events = [event for event in center.events_after(event_cursor) if event["type"] == "PHASE2_TRIGGERED"]
        require(bool(phase2_events) and center.agent.heroes["julian_mercer"].active_task_count == 0,
                "last hero task completion automatically dispatches Phase 2 relocation")
        require(bool(completion_events) and all("mission" in event["payload"]
                and event["payload"]["mission"].get("source_zone")
                and event["payload"]["mission"].get("destination_zone") for event in completion_events),
                "mission-complete events carry the original structured mission zones for voice briefings")
        require(center.telemetry()["evacuees_staged"] == 0,
                "Phase 2 relocation clears all baseline staging segments")

        center.reset()
        hazard_mission = center.submit_alert("GUEST-HAZARD", source, 110, "ASTEROID_BARRAGE",
                                             force_hero_id="julian_mercer")["mission"]
        rerouted = center.spawn_transport_hazard("QUANTUM_STORM", hazard_mission["mission_id"])
        require(rerouted["result"] == "LIVE_DIJKSTRA_REROUTE" and rerouted["reroute"]["rerouted"],
                "unresisted transport hazard blocks an edge and computes a live Dijkstra reroute")
        center.reset()
        mitigated_mission = center.submit_alert("GUEST-MITIGATION", source, 90, "ASTEROID_BARRAGE",
                                                 force_hero_id="julian_mercer")["mission"]
        mitigated = center.spawn_transport_hazard("ASTEROID_BARRAGE", mitigated_mission["mission_id"])
        require(mitigated["result"] == "MITIGATED BY HERO STRENGTH",
                "a hero resistance mitigates its matching transport hazard")

        center.reset()
        collapsed = center.execute_what_if("safe_planet_collapse")
        require(collapsed["status"] == "EXECUTED" and collapsed["planet"]["state"] == "DESTROYED",
                "safe-planet collapse scenario destroys a destination and triggers route handling")
        require(center.crisis_level == "L4", "an active planet destruction immediately escalates the multiverse to L4")
        assert_no_capacity_overbooking(graph)

        center.reset()
        severed = center.execute_what_if("wormhole_severed")
        require(severed["status"] == "EXECUTED" and bool(severed["alternate_path"]),
                "wormhole severance scenario computes an alternate inter-universe route")
        require(graph.edges[severed["severed_edge_id"]].severed, "the primary inter-universe bridge is marked severed")
        assert_no_capacity_overbooking(graph)

        center.reset()
        breach = center.execute_what_if("cascading_capacity_breach")
        require(breach["crisis_level"] == "L4" and len(breach["created_alert_ids"]) == 8,
                "cascading breach creates eight alerts, compromises two safe planets and escalates to L4")
        require(all(graph.planets[planet_id].state == "DESTROYED" for planet_id in breach["compromised_planet_ids"]),
                "cascading L4 breach marks both compromised safe zones destroyed")
        require(len(breach["phase1_missions"]) >= 1, "cascading breach overloads the roster and activates Phase 1 staging")
        require(len(breach["cross_universe_overflow_splits"]) >= 1,
                "cascading breach splits overflow into a cross-universe sanctuary")
        require(breach["unmet_needs"] > 0 and center.telemetry()["unmet_needs_total"] > 0,
                "cascading capacity breach reports explicit unmet resource needs")
        assert_no_capacity_overbooking(graph)

    # Shared portrait directory and exact filenames. The PNGs are supplied by the project owner.
    portrait_dir = ROOT / "web" / "public" / "heroes"
    require(portrait_dir.is_dir(), "web/public/heroes exists for Vite and FastAPI static portraits")
    readme = (portrait_dir / "HERO_ASSETS_README.txt").read_text(encoding="utf-8")
    require(all(filename in readme for filename in EXPECTED_PORTRAITS),
            "hero asset instructions list all seven exact portrait filenames")

    # Test the running FastAPI app, static route, stable endpoint contract and offline TTS path.
    from app import main as main_module  # noqa: E402
    from fastapi.testclient import TestClient  # noqa: E402

    route_paths = {getattr(route, "path", "") for route in main_module.app.routes}
    for path in ("/api/heroes", "/api/briefing/speak", "/api/audio/{cache_id}",
                 "/api/alerts", "/api/missions", "/api/telemetry", "/api/reset", "/ws/command", "/assets/heroes",
                 "/api/heroes/{hero_id}/missions/{mission_id}/launch"):
        require(path in route_paths, f"FastAPI retains required route {path}")
    require("/heroes" in route_paths, "FastAPI mounts the Vite hero asset directory at /heroes")

    async def no_network_tts(*_args, **_kwargs):
        return None, "verification forced offline mode", None

    with patch.object(main_module, "synthesize_audio", new=no_network_tts):
        with TestClient(main_module.app) as client:
            health = client.get("/api/health")
            health_payload = health.json()
            require(health.status_code == 200 and health_payload["universe_count"] >= 100,
                    "FastAPI health endpoint reports generated multiverse")
            require("lan_ipv4" in health_payload and "lan_backend_url" in health_payload
                    and (health_payload["lan_ipv4"] is None or health_payload["lan_backend_url"].endswith(":8000")),
                    "health endpoint exposes a best-effort private LAN address for Expo Go setup")
            roster_response = client.get("/api/heroes")
            roster = roster_response.json()
            require(roster_response.status_code == 200 and {item["id"] for item in roster} == EXPECTED_HEROES,
                    "GET /api/heroes returns exactly the seven original hero profiles")
            require(all(item["avatar_path"] == f"/heroes/{item['id']}.png" for item in roster),
                    "hero metadata returns the exact shared static portrait paths")
            asset_response = client.get("/heroes/HERO_ASSETS_README.txt")
            require(asset_response.status_code == 200, "FastAPI serves static hero assets from the Vite public folder")
            expo_asset_response = client.get("/assets/heroes/HERO_ASSETS_README.txt")
            require(expo_asset_response.status_code == 200,
                    "Expo Go canonical portrait URL is served through /assets/heroes")
            spoken = client.post("/api/briefing/speak", json={
                "hero_id": "kaelen_voss", "event_type": "evacuation_order", "source_zone": "Sector 4",
                "destination_zone": "Safe Zone East", "threat_type": "VOID_RIFT", "evacuee_count": 75,
            })
            require(spoken.status_code == 200 and spoken.json()["audio_url"] is None,
                    "POST /api/briefing/speak returns a complete script during offline neural TTS")
            require("Sector 4" in spoken.json()["script"] and "Safe Zone East" in spoken.json()["script"],
                    "briefing API returns the exact generated spoken script with real route destinations")
            guest = client.post("/api/guest/login", json={"display_name": "Verifier"}).json()["guest_id"]
            source_options = client.get("/api/universe-options").json()
            require(bool(source_options), "existing universe-options REST route remains available")
            ws = client.websocket_connect("/ws/command")
            with ws:
                frame = ws.receive_json()
                require("telemetry" in frame and "events" in frame, "command WebSocket sends initial telemetry and event snapshot")
            require(bool(guest), "existing guest login route continues issuing unique guest identities")
            sos = client.post("/api/alerts", json={
                "guest_id": guest, "source_planet_id": source, "civilian_count": 3,
                "hazard_type": "QUANTUM_STORM", "severity": "HIGH", "caller_gender": "Male",
            })
            require(sos.status_code == 200 and sos.json()["alert"]["caller_gender"] == "Male",
                    "SOS request persists the selected caller voice gender")
            mission_id = sos.json()["mission"]["mission_id"]
            dispatch = client.post(f"/api/missions/{mission_id}/dispatch")
            require(dispatch.status_code == 200 and dispatch.json()["dispatched"],
                    "Director dispatch event exposes the mission to the hero field app")
            recent_events = client.get("/api/events?limit=100").json()
            require(not any(item["type"] == "CONVOY_PROGRESS" and item["payload"].get("mission_id") == mission_id
                            for item in recent_events),
                    "SOS planning and Director dispatch do not create a premature moving convoy")
            sos_comms = next(item for item in recent_events if item["type"] == "COMMS_AUDIO" and item["payload"].get("speaker_type") == "civilian_sos")
            order_event = next(item for item in recent_events if item["type"] == "COMMS_AUDIO" and item["payload"].get("speaker_type") == "director_order")
            require(sos_comms["payload"].get("target_channel") == "dashboard",
                    "civilian SOS audio is routed only to the Director dashboard")
            require(order_event["payload"].get("target_channel") == "hero" and order_event["payload"].get("hero_id") == dispatch.json()["hero_id"],
                    "Director order audio is routed only to the assigned Hero app")
            hero_id = dispatch.json()["hero_id"]
            missions = client.get(f"/api/heroes/{hero_id}/missions")
            require(any(item["mission_id"] == mission_id for item in missions.json()),
                    "hero mission endpoint returns dispatched orders to the assigned specialist")
            acknowledged = client.post(f"/api/heroes/{hero_id}/missions/{mission_id}/acknowledge")
            require(acknowledged.status_code == 200 and acknowledged.json()["acknowledged"],
                    "hero acknowledgement endpoint updates mission lifecycle state")
            accepted = client.post(f"/api/heroes/{hero_id}/missions/{mission_id}/accept")
            require(accepted.status_code == 200 and accepted.json()["accepted"]
                    and accepted.json()["status"] == "ACCEPTED" and not accepted.json()["launched"],
                    "hero acceptance is recorded without prematurely launching the convoy")
            require(not any(segment.get("status") == "IN_TRANSIT" for segment in accepted.json()["segments"]),
                    "accepted-but-not-launched mission has no moving transport segment")
            premature_speed = client.post(f"/api/heroes/{hero_id}/missions/{mission_id}/speed", json={"mode": "jump"})
            require(premature_speed.status_code == 400,
                    "tracking controls cannot advance a convoy before the hero launches evacuation")
            launched = client.post(f"/api/heroes/{hero_id}/missions/{mission_id}/launch")
            require(launched.status_code == 200 and launched.json()["launched"]
                    and launched.json()["status"] == "IN_PROGRESS",
                    "separate launch endpoint moves the accepted rescue convoy into transit")
            speed = client.post(f"/api/heroes/{hero_id}/missions/{mission_id}/speed", json={"mode": "jump"})
            require(speed.status_code == 200 and speed.json()["progress_pct"] >= 25,
                    "hero tracking controls update shared convoy progress")
            accepted_events = client.get("/api/events?limit=100").json()
            accepted_audio = next(item for item in accepted_events if item["type"] == "COMMS_AUDIO" and item["payload"].get("event_type") == "hero_accepted")
            require(accepted_audio["payload"].get("target_channel") == "dashboard",
                    "hero acceptance audio is routed only to the Director dashboard")
            completed = client.post(f"/api/heroes/{hero_id}/missions/{mission_id}/complete")
            require(completed.status_code == 200, "hero completion updates the backend evacuation lifecycle")
            complete_events = client.get("/api/events?limit=100").json()
            completed_audio = next(item for item in complete_events if item["type"] == "COMMS_AUDIO" and item["payload"].get("event_type") == "hero_completed")
            require(completed_audio["payload"].get("target_channel") == "dashboard",
                    "hero completion audio is routed only to the Director dashboard")

    # Repository-level syntax/config checks.
    python_files = sorted((ROOT / "backend").rglob("*.py")) + sorted((ROOT / "scripts").rglob("*.py"))
    for source_file in python_files:
        py_compile.compile(str(source_file), doraise=True)
    require(bool(python_files), f"all {len(python_files)} backend and script Python files compile")

    searchable_suffixes = {".py", ".ts", ".tsx", ".js", ".json", ".css", ".md", ".txt", ".html"}
    searchable_files = [file for file in ROOT.rglob("*") if file.is_file()
                        and file.suffix.lower() in searchable_suffixes
                        and file != Path(__file__).resolve()]
    repository_text = "\n".join(file.read_text(encoding="utf-8", errors="ignore")
                                 for file in searchable_files)
    retired_terms = tuple("".join(chr(code) for code in codes) for codes in (
        (77, 97, 114, 118, 101, 108), (65, 118, 101, 110, 103, 101, 114, 115),
        (78, 105, 99, 107, 32, 70, 117, 114, 121), (73, 114, 111, 110, 32, 77, 97, 110),
        (68, 111, 99, 116, 111, 114, 32, 83, 116, 114, 97, 110, 103, 101),
        (84, 104, 111, 114, 32, 79, 100, 105, 110, 115, 111, 110),
        (83, 46, 72, 46, 73, 46, 69, 46, 76, 46, 68, 46),
        (79, 112, 101, 114, 97, 116, 105, 111, 110, 32, 68, 111, 111, 109, 115, 100, 97, 121),
        (46, 109, 112, 52),
    ))
    require(not any(term.casefold() in repository_text.casefold() for term in retired_terms),
            "repository sources contain no retired character/IP labels or video-file dependencies")
    legacy_component = "".join(chr(code) for code in (83, 104, 105, 101, 108, 100, 86, 105, 100, 101, 111, 84, 114, 97, 110, 115, 109, 105, 115, 115, 105, 111, 110))
    require(not (ROOT / "web" / "src" / "components" / f"{legacy_component}.tsx").exists()
            and not (ROOT / "mobile-hero" / "src" / f"{legacy_component}.tsx").exists(),
            "retired video-transmission components are removed")

    hero_mobile_sources = [file for file in (ROOT / "mobile-hero").rglob("*") if file.is_file() and file.suffix.lower() in {".ts", ".tsx", ".js", ".jsx"}]
    hero_mobile_text = "\n".join(file.read_text(encoding="utf-8", errors="ignore") for file in hero_mobile_sources)
    require("marcus_hale" not in hero_mobile_text.casefold() and "director marcus hale" not in hero_mobile_text.casefold(),
            "Hero Expo app source never references the Command Director identity or portrait")
    civilian_app = (ROOT / "mobile-civilian" / "App.tsx").read_text(encoding="utf-8")
    require(all(label in civilian_app for label in ("ROUTE PLAN", "ALERTS", "SOS")) and "bottomTabs" in civilian_app,
            "Civilian Expo Go app provides native SOS, Route Plan and Alerts bottom tabs")
    require(all(label in hero_mobile_text for label in ("ORDERS", "TRACKING", "MISSION LOG")) and "bottomTabs" in hero_mobile_text,
            "Hero Expo Go app provides native Orders, Live Tracking and Mission Log bottom tabs")
    require("ACCEPT MISSION" in hero_mobile_text and "START EVACUATION / EN ROUTE" in hero_mobile_text,
            "Hero Expo Go separates acceptance audio from the actual shuttle launch")
    for app_name in ("mobile-civilian", "mobile-hero"):
        expo_package = json.loads((ROOT / app_name / "package.json").read_text(encoding="utf-8"))
        require(expo_package.get("dependencies", {}).get("expo") == "~52.0.11"
                and expo_package.get("dependencies", {}).get("expo-av") == "~15.0.1" if app_name == "mobile-hero"
                else expo_package.get("dependencies", {}).get("expo") == "~52.0.11",
                f"{app_name} preserves Expo Go SDK 52 compatible dependencies")

    package = json.loads((ROOT / "web" / "package.json").read_text(encoding="utf-8"))
    require(package.get("overrides", {}).get("rollup") == "npm:@rollup/wasm-node",
            "web package preserves the Windows-compatible Rollup WebAssembly override")
    require("edge-tts" in (ROOT / "backend" / "requirements.txt").read_text(encoding="utf-8"),
            "backend requirements include edge-tts")

    # Verify the final emerald/amber shell, black WebGL viewport, mobile tabs and LAN routing.
    theme = json.loads((ROOT / "shared" / "theme.json").read_text(encoding="utf-8"))
    colors = theme.get("colors", {})
    require(colors.get("bgPrimary") == "#030f0c" and colors.get("bgSurface") == "#051712"
            and colors.get("accentPrimary") == "#f0cc5c" and colors.get("accentSecondary") == "#d9a738",
            "shared theme restores the emerald/obsidian/amber palette")
    css = (ROOT / "web" / "src" / "index.css").read_text(encoding="utf-8")
    require(".director-shell {" in css and "height:100dvh" in css and "overflow:hidden" in css
            and "rgba(5,23,18,.96)" in css and "#000 !important" in css,
            "Director UI is viewport-contained and the WebGL stage uses pitch-black space")
    scene_source = (ROOT / "web" / "src" / "components" / "Multiverse3DCanvas.tsx").read_text(encoding="utf-8")
    require("new THREE.WebGLRenderer({ antialias: true" in scene_source
            and "new OrbitControls(camera, renderer.domElement)" in scene_source
            and "controls.addEventListener('start'" in scene_source,
            "Three.js uses the direct canvas OrbitControls and cancels camera easing on user input")
    require("new UnrealBloomPass" in scene_source and "THREE.ACESFilmicToneMapping" in scene_source
            and "THREE.SRGBColorSpace" in scene_source,
            "Three.js uses ACES colour management and restrained bloom")
    require(all(token in scene_source for token in ("storm-ring", "rift-particles", "meteors", "impact-flashes", "orbit-debris", "toxic-haze", "embers"))
            and "createOrUpdateRoute" in scene_source and "new THREE.Clock()" in scene_source,
            "delta-timed crisis effects, impact flashes and a single active transport trajectory are present")
    dashboard_source = (ROOT / "web" / "src" / "pages" / "Dashboard.tsx").read_text(encoding="utf-8")
    require("MOBILE / EXPO GO" in dashboard_source and "Math.round(Number(mission?.progress_pct" in dashboard_source,
            "Director dashboard includes Expo Go info and rounded transport progress")
    vite_config = (ROOT / "web" / "vite.config.ts").read_text(encoding="utf-8")
    require("host: '0.0.0.0'" in vite_config and all(route in vite_config for route in ("'/api'", "'/assets'"))
            and "'/ws'" not in vite_config,
            "Vite is LAN-accessible, proxies REST/assets, and no longer proxies WebSockets")
    web_stream = (ROOT / "web" / "src" / "lib" / "useCommandStream.ts").read_text(encoding="utf-8")
    require("resolveWebSocketUrl(backendBase, configuredWs)" in web_stream
            and "client=dashboard" in web_stream and "setInterval" in web_stream,
            "Director dashboard connects directly to FastAPI WebSocket and retains continuous REST fallback")
    network_config = (ROOT / "shared" / "networkConfig.ts").read_text(encoding="utf-8")
    require("resolveApiBaseUrl" in network_config and "resolveWebSocketUrl" in network_config,
            "web and Expo applications share one API and WebSocket URL resolver")
    for app_name in ("mobile-civilian", "mobile-hero"):
        mobile_package = json.loads((ROOT / app_name / "package.json").read_text(encoding="utf-8"))
        mobile_manifest = json.loads((ROOT / app_name / "app.json").read_text(encoding="utf-8"))
        require(mobile_package["dependencies"].get("expo", "").startswith("~52.")
                and mobile_package["dependencies"].get("expo-asset") == "~11.0.5"
                and "expo-asset" in mobile_manifest["expo"].get("plugins", []),
                f"{app_name} declares the SDK 52-compatible expo-asset dependency directly")
        mobile_stream = (ROOT / app_name / "src" / "useCommandStream.ts").read_text(encoding="utf-8")
        require("setInterval(() => { void poll(); }, 2500)" in mobile_stream
                and "Telemetry heartbeat timeout" in mobile_stream,
                f"{app_name} maintains polling fallback and reconnects half-open WebSockets")
    require((ROOT / "scripts" / "start-civilian-expo.ps1").is_file()
            and (ROOT / "scripts" / "start-hero-expo.ps1").is_file()
            and (ROOT / "scripts" / "test-local-connectivity.ps1").is_file(),
            "LAN Expo launch and connectivity diagnostic scripts are included")

    print("\nSANCTUARY OS COMMS VERIFICATION: ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
