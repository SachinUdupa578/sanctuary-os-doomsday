from __future__ import annotations

import asyncio
import secrets
import logging
import ipaddress
import socket
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .services.briefing_formatter import format_briefing, format_civilian_sos
from .services.command_center import CommandCenter, HAZARDS
from .services.event_store import EventStore
from .services.multiverse_engine import MultiverseEngine
from .services.tts_service import civilian_voice_profile, get_cached_audio, synthesize_audio
from .settings import CORS_ORIGINS, DATABASE_PATH, HERO_ASSET_DIR, UNIVERSE_COUNT

HERO_ASSET_DIR.mkdir(parents=True, exist_ok=True)
store = EventStore(DATABASE_PATH)
graph = MultiverseEngine(universe_count=UNIVERSE_COUNT, seed=42)
command_center = CommandCenter(graph, store)
guest_sessions: set[str] = set()
logger = logging.getLogger("sanctuary.assets")


def detect_lan_ipv4() -> str | None:
    """Best-effort LAN address for Expo Go setup; does not send network traffic."""
    candidates: list[str] = []
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("192.0.2.1", 80))
        candidates.append(str(probe.getsockname()[0]))
    except OSError:
        pass
    finally:
        probe.close()
    try:
        _, _, addresses = socket.gethostbyname_ex(socket.gethostname())
        candidates.extend(addresses)
    except OSError:
        pass
    for candidate in candidates:
        try:
            parsed = ipaddress.ip_address(candidate)
        except ValueError:
            continue
        if parsed.version == 4 and parsed.is_private and not parsed.is_loopback and not parsed.is_link_local:
            return str(parsed)
    return None


class AlertRequest(BaseModel):
    guest_id: str = Field(min_length=3, max_length=80)
    source_planet_id: str
    civilian_count: int = Field(ge=1, le=10000)
    hazard_type: str = "QUANTUM_STORM"
    severity: str = "HIGH"
    custom_notes: str = Field(default="", max_length=240)
    caller_gender: str = Field(default="Female", pattern=r"^(Male|Female)$")
    force_hero_id: str | None = None


class HazardRequest(BaseModel):
    hazard_type: str | None = None
    mission_id: str | None = None


class BurstRequest(BaseModel):
    count: int = Field(default=5, ge=1, le=20)


class GuestLoginRequest(BaseModel):
    display_name: str = Field(default="Guest", max_length=40)


class MissionSpeedRequest(BaseModel):
    mode: str = Field(pattern=r"^(1x|3x|jump|jump_25|\+25%)$")


class BriefingRequest(BaseModel):
    hero_id: str | None = Field(default=None, min_length=2, max_length=64)
    speaker_type: str = Field(default="hero", max_length=24)
    target_channel: str = Field(default="dashboard", pattern=r"^(dashboard|hero)$")
    caller_gender: str = Field(default="Female", max_length=12)
    event_type: str = Field(default="evacuation_order", max_length=40)
    source_zone: str | None = None
    destination_zone: str | None = None
    safe_zone: str | None = None
    threat_type: str | None = None
    incident: str | None = None
    route_notes: str | list[str] | None = None
    eta: str | None = None
    priority: str | None = None
    assigned_units: str | list[str] | None = None
    evacuee_count: int | None = Field(default=None, ge=0, le=100000)
    civilian_count: int | None = Field(default=None, ge=0, le=100000)
    custom_notes: str | None = None
    source_dock: str | None = None
    raw_text: str | None = Field(default=None, max_length=1200)
    mission_id: str | None = None


websocket_clients: set[WebSocket] = set()
websocket_event_cursors: dict[WebSocket, int] = {}
websocket_client_roles: dict[WebSocket, str] = {}


async def telemetry_broadcast_loop() -> None:
    """Advance the simulation and publish one shared 1 Hz snapshot to connected clients."""
    while True:
        command_center.tick()
        snapshot = command_center.telemetry()
        disconnected: list[WebSocket] = []
        for client in tuple(websocket_clients):
            last_id = websocket_event_cursors.get(client, 0)
            if command_center.event_sequence < last_id:
                last_id = 0
            new_events = command_center.events_after(last_id)
            try:
                await client.send_json({
                    "type": "TELEMETRY", "telemetry": snapshot,
                    "events": new_events, "server_time": snapshot["server_time"],
                })
                if new_events:
                    websocket_event_cursors[client] = new_events[-1]["id"]
            except Exception:
                disconnected.append(client)
        for client in disconnected:
            websocket_clients.discard(client)
            websocket_event_cursors.pop(client, None)
        await asyncio.sleep(1)


@asynccontextmanager
async def lifespan(_: FastAPI):
    required = (
        "tariq_zayn.png", "elena_reyes.png", "nadia_volkov.png", "sora_takahashi.png",
        "marcus_hale.png", "julian_mercer.png", "kaelen_voss.png",
    )
    missing = [name for name in required if not (HERO_ASSET_DIR / name).is_file()]
    if missing:
        logger.warning("Missing hero portraits in %s: %s", HERO_ASSET_DIR, ", ".join(missing))
    else:
        logger.info("All seven hero portraits are available in %s", HERO_ASSET_DIR)
    command_center.tick()
    broadcaster = asyncio.create_task(telemetry_broadcast_loop(), name="sanctuary-telemetry-broadcast")
    try:
        yield
    finally:
        broadcaster.cancel()
        await asyncio.gather(broadcaster, return_exceptions=True)
        for client in tuple(websocket_clients):
            try:
                await client.close(code=1001, reason="Command server shutting down")
            except RuntimeError:
                pass
        websocket_clients.clear()
        websocket_event_cursors.clear()
        websocket_client_roles.clear()


app = FastAPI(
    title="SANCTUARY OS · Multiverse Command",
    description="Real-time multiverse evacuation command, routing, telemetry and original hero dispatch.",
    version="2.0.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/heroes", StaticFiles(directory=str(HERO_ASSET_DIR), check_dir=True), name="heroes")
app.mount("/assets/heroes", StaticFiles(directory=str(HERO_ASSET_DIR), check_dir=True), name="hero-assets")



@app.get("/")
async def root() -> dict[str, Any]:
    return {"service": "SANCTUARY OS", "status": "ONLINE", "director": "MARCUS HALE",
            "universe_count": len(graph.universes), "api": "/docs"}


@app.get("/health")
@app.get("/api/health")
async def health() -> dict[str, Any]:
    lan_ipv4 = detect_lan_ipv4()
    return {"status": "ONLINE", "database": str(DATABASE_PATH), "hero_assets_mount": "/assets/heroes",
            "universe_count": len(graph.universes), "star_system_count": len(graph.star_systems),
            "planet_count": len(graph.planets),
            "connected_civilian_devices": sum(1 for role in websocket_client_roles.values() if role == "civilian"),
            "connected_hero_devices": sum(1 for role in websocket_client_roles.values() if role == "hero"),
            "connected_dashboard_devices": sum(1 for role in websocket_client_roles.values() if role == "dashboard"),
            "lan_ipv4": lan_ipv4,
            "lan_backend_url": f"http://{lan_ipv4}:8000" if lan_ipv4 else None,
            "missing_hero_portraits": [name for name in ("tariq_zayn.png", "elena_reyes.png", "nadia_volkov.png", "sora_takahashi.png", "marcus_hale.png", "julian_mercer.png", "kaelen_voss.png") if not (HERO_ASSET_DIR / name).is_file()] }


@app.get("/api/multiverse")
async def multiverse() -> dict[str, Any]:
    return graph.universe_summary()


@app.get("/api/universes/{universe_id}")
async def universe_detail(universe_id: str) -> dict[str, Any]:
    try:
        return graph.universe_detail(universe_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/planets/{planet_id}")
async def planet_detail(planet_id: str) -> dict[str, Any]:
    try:
        return graph.planet_detail(planet_id, command_center.crisis_level)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/telemetry")
async def telemetry() -> dict[str, Any]:
    return command_center.telemetry()


@app.get("/api/dashboard")
async def dashboard_state() -> dict[str, Any]:
    return command_center.dashboard_state()


@app.get("/api/heroes")
async def heroes() -> list[dict[str, Any]]:
    return command_center.agent.roster()


@app.get("/api/heroes/{hero_id}")
async def hero_profile(hero_id: str) -> dict[str, Any]:
    hero = command_center.agent.heroes.get(hero_id)
    if hero is None:
        raise HTTPException(status_code=404, detail="UNKNOWN_HERO")
    return hero.to_dict()


@app.get("/api/alerts")
async def alerts() -> list[dict[str, Any]]:
    return command_center.alerts[-100:]


@app.get("/api/missions")
async def missions() -> list[dict[str, Any]]:
    return list(command_center.missions.values())[-100:]


@app.get("/api/universe-options")
async def universe_options() -> list[dict[str, Any]]:
    return [{"id": universe.id, "name": universe.name,
             "dedicated_safe_zone": universe.dedicated_safe_zone,
             "safe_zone_label": "DEDICATED SAFE ZONE" if universe.dedicated_safe_zone else None}
            for universe in graph.universes.values()]


@app.get("/api/universes/{universe_id}/locations")
async def universe_locations(universe_id: str) -> dict[str, Any]:
    try:
        universe = graph.universes[universe_id]
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="UNKNOWN_UNIVERSE") from exc
    return {
        "universe_id": universe_id,
        "star_systems": [{"id": system_id, "name": graph.star_systems[system_id].name,
                           "planets": [{"id": planet_id, "name": graph.planets[planet_id].name,
                                        "state": graph.planets[planet_id].state}
                                       for planet_id in graph.star_systems[system_id].planet_ids]}
                          for system_id in universe.star_system_ids],
    }


@app.post("/api/guest/login")
async def guest_login(request: GuestLoginRequest) -> dict[str, Any]:
    guest_id = f"GUEST-{secrets.randbelow(9000) + 1000}"
    while guest_id in guest_sessions:
        guest_id = f"GUEST-{secrets.randbelow(9000) + 1000}"
    guest_sessions.add(guest_id)
    return {"guest_id": guest_id, "display_name": request.display_name, "mode": "GUEST"}


@app.post("/api/alerts")
async def create_alert(request: AlertRequest) -> dict[str, Any]:
    if request.guest_id not in guest_sessions:
        raise HTTPException(status_code=401, detail="GUEST_SESSION_EXPIRED · CREATE A NEW GUEST SESSION")
    try:
        return command_center.submit_alert(request.guest_id, request.source_planet_id,
                                           request.civilian_count, request.hazard_type,
                                           request.force_hero_id, request.severity, request.custom_notes,
                                           request.caller_gender)
    except (ValueError, KeyError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/heroes/{hero_id}/missions")
async def hero_missions(hero_id: str) -> list[dict[str, Any]]:
    try:
        return command_center.hero_missions(hero_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/missions/{mission_id}/dispatch")
async def dispatch_mission(mission_id: str) -> dict[str, Any]:
    try:
        return command_center.dispatch_mission(mission_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/heroes/{hero_id}/missions/{mission_id}/acknowledge")
async def acknowledge_mission(hero_id: str, mission_id: str) -> dict[str, Any]:
    try:
        return command_center.acknowledge_mission(hero_id, mission_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/heroes/{hero_id}/missions/{mission_id}/boarded")
async def mark_evacuees_boarded(hero_id: str, mission_id: str) -> dict[str, Any]:
    try:
        return command_center.mark_evacuees_boarded(hero_id, mission_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/heroes/{hero_id}/missions/{mission_id}/speed")
async def mission_tracking_speed(hero_id: str, mission_id: str, request: MissionSpeedRequest) -> dict[str, Any]:
    try:
        return command_center.set_mission_speed(hero_id, mission_id, request.mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/heroes/{hero_id}/status-ping")
async def hero_status_ping(hero_id: str, note: str = "Field channel nominal") -> dict[str, Any]:
    try:
        return command_center.hero_status_ping(hero_id, note)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/heroes/{hero_id}/missions/{mission_id}/accept")
async def accept_mission(hero_id: str, mission_id: str) -> dict[str, Any]:
    try:
        return command_center.accept_mission(hero_id, mission_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/heroes/{hero_id}/missions/{mission_id}/launch")
async def launch_mission(hero_id: str, mission_id: str) -> dict[str, Any]:
    try:
        return command_center.launch_mission(hero_id, mission_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/heroes/{hero_id}/missions/{mission_id}/complete")
async def complete_mission(hero_id: str, mission_id: str) -> dict[str, Any]:
    try:
        return command_center.complete_mission(hero_id, mission_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/hazards/spawn")
async def spawn_hazard(request: HazardRequest) -> dict[str, Any]:
    try:
        return command_center.spawn_transport_hazard(request.hazard_type, request.mission_id)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/demo/burst")
async def burst_alerts(request: BurstRequest) -> dict[str, Any]:
    try:
        created = command_center.spawn_burst(request.count)
        return {"created": created, "crisis_level": command_center.crisis_level}
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/multiverse/what-if/{scenario_id}")
async def what_if(scenario_id: str) -> dict[str, Any]:
    try:
        return command_center.execute_what_if(scenario_id)
    except (ValueError, KeyError, RuntimeError, IndexError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/command/crisis/{level}")
async def change_crisis_level(level: str) -> dict[str, Any]:
    try:
        return command_center.set_crisis_level(level.upper())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/reset")
async def reset_multiverse() -> dict[str, Any]:
    result = command_center.reset()
    guest_sessions.clear()
    command_center.emit("MULTIVERSE_RESET", {"recipient": "Director Marcus Hale", "message": "Clean baseline restored."})
    return result


@app.get("/api/hero/{hero_id}/briefing")
async def hero_briefing(hero_id: str) -> dict[str, Any]:
    """Compatibility endpoint retained for existing hero clients; no video assets are used."""
    hero = command_center.agent.heroes.get(hero_id)
    if hero is None:
        raise HTTPException(status_code=404, detail="UNKNOWN_HERO")
    return {"hero_id": hero_id, "hero": hero.to_dict(), "avatar_path": hero.avatar_path,
            "voice_profile": hero.to_dict()["voice_profile"]}


@app.post("/api/briefing/speak")
async def briefing_speak(request: BriefingRequest) -> dict[str, Any]:
    body = request.model_dump()
    speaker_type = request.speaker_type.strip().lower()
    speaker = None
    if speaker_type == "civilian_sos":
        if request.caller_gender.strip().title() not in {"Male", "Female"}:
            raise HTTPException(status_code=422, detail="CALLER_GENDER_MUST_BE_MALE_OR_FEMALE")
        formatted = format_civilian_sos(body)
        profile = civilian_voice_profile(request.caller_gender)
        speaker_id = str(profile["speaker_id"])
        speaker = {"id": speaker_id, "name": "Civilian SOS Caller", "role": "Emergency caller",
                   "gender": profile["gender"], "avatar_path": None,
                   "voice_profile": {key: value for key, value in profile.items() if key != "preferred_names"}}
    elif speaker_type == "director_order":
        if not request.hero_id or request.hero_id not in command_center.agent.heroes:
            raise HTTPException(status_code=422, detail="FIELD_HERO_RECIPIENT_REQUIRED")
        recipient = command_center.agent.heroes[request.hero_id]
        director = next((item for item in command_center.agent.heroes.values() if item.role == "Command Director"), None)
        if director is None:
            raise HTTPException(status_code=503, detail="COMMAND_DIRECTOR_VOICE_PROFILE_UNAVAILABLE")
        director_body = {**body, "hero_id": director.id, "event_type": "evacuation_order",
                         "assigned_units": recipient.name}
        formatted = format_briefing(director_body)
        profile = director.voice_profile
        speaker_id = director.id
        speaker = {"id": director.id, "name": "Command Director", "role": "Command authority",
                   "gender": director.voice_profile.get("gender"), "voice_profile": director.voice_profile,
                   "avatar_path": None}
    else:
        if not request.hero_id:
            raise HTTPException(status_code=422, detail="HERO_ID_REQUIRED_FOR_HERO_TRANSMISSION")
        hero = command_center.agent.heroes.get(request.hero_id)
        if hero is None:
            raise HTTPException(status_code=404, detail=f"UNKNOWN_HERO:{request.hero_id}")
        try:
            formatted = format_briefing(body)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        profile = hero.voice_profile
        speaker_id = hero.id
        speaker = hero.to_dict()
    # Emotion is encoded in prosody parameters, not spoken stage directions or raw SSML.
    profile = dict(profile)
    emotion = "urgent" if speaker_type == "civilian_sos" else (
        "command" if speaker_type == "director_order" else request.event_type
    )
    if speaker_type == "civilian_sos":
        profile.update(rate="+20%", pitch="+13Hz", volume="+15%")
    elif speaker_type == "director_order":
        profile.update(rate="+2%", pitch="-8Hz", volume="+8%")
    elif request.event_type == "hero_accepted":
        profile.update(rate="+6%", pitch="-1Hz", volume="+0%")
    elif request.event_type == "hero_completed":
        profile.update(rate="-6%", pitch="-4Hz", volume="+0%")
    cache_id, audio_error, resolved_voice = await synthesize_audio(
        speaker_id, formatted["script"], profile, emotion=emotion
    )
    audio_url = f"/api/audio/{cache_id}" if cache_id else None
    return {
        "hero_id": request.hero_id if speaker_type == "director_order" else (speaker.get("id") if speaker_type != "civilian_sos" else None),
        "hero": None if speaker_type in {"civilian_sos", "director_order"} else speaker,
        "speaker": speaker, "speaker_type": speaker_type, "target_channel": ("hero" if speaker_type == "director_order" else "dashboard"),
        "speaker_gender": profile.get("gender"), "voice_name": resolved_voice,
        "event_type": formatted["event_type"], "event_label": formatted["event_label"],
        "script": formatted["script"], "audio_url": audio_url, "cache_id": cache_id,
        "audio_error": audio_error,
    }


@app.get("/api/audio/{cache_id}")
async def briefing_audio(cache_id: str) -> Response:
    audio = get_cached_audio(cache_id)
    if audio is None:
        raise HTTPException(status_code=404, detail="AUDIO_CACHE_MISS · REQUEST THE BRIEFING AGAIN")
    return Response(content=audio, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/events")
async def recent_events(limit: int = 50) -> list[dict[str, Any]]:
    return list(command_center.events)[-max(1, min(200, limit)):]


@app.websocket("/ws")
@app.websocket("/ws/command")
async def command_stream(websocket: WebSocket) -> None:
    await websocket.accept()
    websocket_clients.add(websocket)
    websocket_event_cursors[websocket] = 0
    role = str(websocket.query_params.get("client", "dashboard")).lower()
    websocket_client_roles[websocket] = role if role in {"civilian", "hero"} else "dashboard"
    try:
        initial_events = command_center.events_after(0)
        initial_snapshot = command_center.telemetry()
        await websocket.send_json({
            "type": "TELEMETRY", "telemetry": initial_snapshot,
            "events": initial_events, "server_time": initial_snapshot["server_time"],
        })
        if initial_events:
            websocket_event_cursors[websocket] = initial_events[-1]["id"]
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        return
    except RuntimeError:
        return
    finally:
        websocket_clients.discard(websocket)
        websocket_event_cursors.pop(websocket, None)
        websocket_client_roles.pop(websocket, None)
