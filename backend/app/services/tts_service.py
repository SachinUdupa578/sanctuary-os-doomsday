from __future__ import annotations

import asyncio
import hashlib
import tempfile
from pathlib import Path
from typing import Any

try:
    import edge_tts  # type: ignore[import-not-found]
except ImportError:  # Server remains usable through browser speech fallback.
    edge_tts = None  # type: ignore[assignment]

_AUDIO_CACHE: dict[str, bytes] = {}
_AUDIO_LOCKS: dict[str, asyncio.Lock] = {}
_MAX_CACHE_ITEMS = 160
_VOICE_ROWS: list[dict[str, Any]] | None = None
_VOICE_ROWS_LOCK = asyncio.Lock()

# Known gender metadata is used only when the online voice directory is unavailable.
# It never permits a cross-gender fallback.
_KNOWN_VOICES: dict[str, str] = {
    "en-US-ChristopherNeural": "Male", "en-US-AndrewNeural": "Male",
    "en-US-BrianNeural": "Male", "en-US-EricNeural": "Male",
    "en-US-GuyNeural": "Male", "en-US-RogerNeural": "Male",
    "en-AU-WilliamMultilingualNeural": "Male", "en-GB-OliverNeural": "Male",
    "en-US-AriaNeural": "Female", "en-US-EmmaNeural": "Female",
    "en-US-JennyNeural": "Female", "en-US-MichelleNeural": "Female",
    "en-US-AvaNeural": "Female", "en-US-AnaNeural": "Female",
}


def cache_id_for(speaker_id: str, script: str, emotion: str = "neutral") -> str:
    """Cache audio by speaker, delivery style and exact spoken script."""
    return hashlib.sha256(f"{speaker_id}\0{emotion}\0{script}".encode("utf-8")).hexdigest()[:32]


def get_cached_audio(cache_id: str) -> bytes | None:
    return _AUDIO_CACHE.get(cache_id)


async def available_english_voices(force_refresh: bool = False) -> list[dict[str, Any]]:
    """Load the Edge voice catalogue once and retain gender/locale metadata."""
    global _VOICE_ROWS
    if edge_tts is None:
        return []
    if _VOICE_ROWS is not None and not force_refresh:
        return _VOICE_ROWS
    async with _VOICE_ROWS_LOCK:
        if _VOICE_ROWS is not None and not force_refresh:
            return _VOICE_ROWS
        rows = await asyncio.wait_for(edge_tts.list_voices(), timeout=10)
        _VOICE_ROWS = [
            row for row in rows
            if str(row.get("Locale", "")).lower().startswith("en-")
            and str(row.get("ShortName") or "").strip()
            and str(row.get("Gender", "")).strip().lower() in {"male", "female"}
        ]
        return _VOICE_ROWS


def _preferred_shortnames(profile: dict[str, Any]) -> list[str]:
    values = profile.get("preferred_names")
    if isinstance(values, (list, tuple)):
        candidates = [str(value) for value in values if value]
    else:
        candidates = []
    configured = str(profile.get("name") or "")
    if configured and configured not in candidates:
        candidates.insert(0, configured)
    return candidates


async def resolve_gendered_voice(profile: dict[str, Any]) -> tuple[str | None, str]:
    """Return a voice only when its declared gender matches the speaker profile."""
    expected_gender = str(profile.get("gender") or "").strip().title()
    if expected_gender not in {"Male", "Female"}:
        return None, "VOICE_GENDER_NOT_CONFIGURED"
    preferred = _preferred_shortnames(profile)
    try:
        rows = await available_english_voices()
        by_name = {str(row["ShortName"]): row for row in rows}
        for shortname in preferred:
            row = by_name.get(shortname)
            if row and str(row.get("Gender", "")).title() == expected_gender:
                return shortname, "VOICE_CATALOG_MATCH"
        same_gender = sorted(
            str(row["ShortName"]) for row in rows
            if str(row.get("Gender", "")).title() == expected_gender
        )
        if same_gender:
            # Use a stable hash to spread fallback assignments without gender crossover.
            seed = str(profile.get("speaker_id") or (preferred[0] if preferred else expected_gender))
            index = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:8], 16) % len(same_gender)
            return same_gender[index], "SAME_GENDER_CATALOG_FALLBACK"
        return None, f"NO_ENGLISH_{expected_gender.upper()}_VOICE_AVAILABLE"
    except Exception:
        # The directory may be offline. Try only a profile shortname whose gender is
        # explicitly known locally; no generic or opposite-gender fallback is allowed.
        for shortname in preferred:
            if _KNOWN_VOICES.get(shortname) == expected_gender:
                return shortname, "CONFIGURED_GENDER_SAFE_NETWORK_FALLBACK"
        return None, "VOICE_DIRECTORY_UNAVAILABLE_AND_NO_GENDER_SAFE_PROFILE"


async def _save_with_voice(text: str, voice: str, rate: str, pitch: str, volume: str = "+0%") -> bytes:
    if edge_tts is None:
        raise RuntimeError("EDGE_TTS_NOT_INSTALLED")
    with tempfile.TemporaryDirectory(prefix="sanctuary-voice-") as folder:
        target = Path(folder) / "briefing.mp3"
        communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, volume=volume)
        await asyncio.wait_for(communicate.save(str(target)), timeout=28)
        if not target.is_file() or target.stat().st_size < 128:
            raise RuntimeError("EDGE_TTS_RETURNED_EMPTY_AUDIO")
        return target.read_bytes()


def civilian_voice_profile(gender: str = "Female") -> dict[str, Any]:
    normalized = "Male" if str(gender).lower() == "male" else "Female"
    if normalized == "Male":
        return {
            "speaker_id": "civilian_sos_male", "gender": "Male",
            "name": "en-US-GuyNeural",
            "preferred_names": ("en-US-GuyNeural", "en-US-AndrewNeural", "en-US-ChristopherNeural"),
            "rate": "+20%", "pitch": "+13Hz", "volume": "+15%",
        }
    return {
        "speaker_id": "civilian_sos_female", "gender": "Female",
        "name": "en-US-JennyNeural",
        "preferred_names": ("en-US-JennyNeural", "en-US-AnaNeural", "en-US-EmmaNeural"),
        "rate": "+20%", "pitch": "+13Hz", "volume": "+15%",
    }


async def synthesize_audio(
    speaker_id: str, script: str, voice_profile: dict[str, Any], emotion: str = "neutral"
) -> tuple[str | None, str | None, str | None]:
    """Create cached MP3 bytes, preserving the exact gender of the configured speaker."""
    cache_id = cache_id_for(speaker_id, script, emotion)
    if cache_id in _AUDIO_CACHE:
        selected, _ = await resolve_gendered_voice(voice_profile)
        return cache_id, None, selected
    if edge_tts is None:
        return None, "edge-tts is not installed; browser speech fallback is available", None

    lock = _AUDIO_LOCKS.setdefault(cache_id, asyncio.Lock())
    async with lock:
        if cache_id in _AUDIO_CACHE:
            selected, _ = await resolve_gendered_voice(voice_profile)
            return cache_id, None, selected

        voice, resolution = await resolve_gendered_voice(voice_profile)
        if not voice:
            return None, resolution, None
        rate = str(voice_profile.get("rate") or "+0%")
        pitch = str(voice_profile.get("pitch") or "+0Hz")
        volume = str(voice_profile.get("volume") or "+0%")
        try:
            audio = await _save_with_voice(script, voice, rate, pitch, volume)
            _AUDIO_CACHE[cache_id] = audio
            while len(_AUDIO_CACHE) > _MAX_CACHE_ITEMS:
                _AUDIO_CACHE.pop(next(iter(_AUDIO_CACHE)))
            return cache_id, None, voice
        except Exception as exc:  # network/rate-limit/availability errors remain non-fatal
            return None, f"{type(exc).__name__}: {exc}"[:240], voice
        finally:
            _AUDIO_LOCKS.pop(cache_id, None)
