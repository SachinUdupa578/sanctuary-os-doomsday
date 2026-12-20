from __future__ import annotations

import hashlib
import re
from typing import Any, Mapping

from .hero_config import HERO_CONFIG_BY_ID

EVENT_LABELS = {
    "evacuation_order": "EVACUATION ORDER",
    "dispatch": "DISPATCH ORDER",
    "status_update": "STATUS UPDATE",
    "mission_complete": "MISSION COMPLETE",
    "alert": "PRIORITY ALERT",
    "hero_accepted": "MISSION ACCEPTED",
    "hero_completed": "MISSION COMPLETE",
}

EVENT_LINES: dict[str, dict[str, tuple[str, ...]]] = {
    "evacuation_order": {
        "context": (
            "Threat pattern {threat} is active in {source}.",
            "We've confirmed {threat} activity across {source}.",
            "I'm tracking {threat} conditions over {source}.",
        ),
        "action": (
            "Move {count} out of {source} and route them to {destination}.",
            "Begin immediate extraction of {count} from {source}; send them to {destination}.",
            "Clear {source} and transfer {count} into {destination}.",
        ),
        "route": ("Take {route}.", "Proceed along {route}.", "The approved route is {route}."),
        "priority": ("Priority is {priority}.", "Treat this as {priority}.", "Mark the operation {priority}."),
        "units": ("Assigned support: {units}.", "Supporting this operation: {units}.", "My assigned units are {units}."),
    },
    "dispatch": {
        "assignment": (
            "I'm taking the assignment from {source} to {destination}.",
            "My tasking is to move the operation from {source} into {destination}.",
            "I've got the route from {source} to {destination}.",
        ),
        "manifest": (
            "The manifest covers {count}.",
            "We have {count} on this evacuation manifest.",
            "My team is responsible for {count}.",
        ),
        "route": ("Route confirmed: {route}.", "We'll move via {route}.", "I'll follow {route}."),
        "eta": ("Estimated arrival is {eta}.", "Current arrival estimate: {eta}.", "I expect arrival in {eta}."),
    },
    "status_update": {
        "progress": (
            "Current status: {count} are moving from {source} toward {destination}.",
            "Field check: {count} are progressing out of {source} and into {destination}.",
            "The convoy is transferring {count} from {source} to {destination}.",
        ),
        "route": ("Route update: {route}.", "We're following {route}.", "The active corridor is {route}."),
        "eta": ("Current estimated arrival is {eta}.", "Arrival estimate remains {eta}.", "Our updated ETA is {eta}."),
        "priority": ("Priority remains {priority}.", "The operation remains {priority}.", "We're maintaining {priority} handling."),
    },
    "mission_complete": {
        "incident": (
            "The {threat} incident affecting {source} has been contained.",
            "We've stabilized the {threat} event over {source}.",
            "The {threat} threat at {source} is no longer active.",
        ),
        "arrival": (
            "{count} reached {destination} safely.",
            "{count} have been received at {destination}.",
            "The evacuation delivered {count} to {destination} without further incident.",
        ),
        "secure": (
            "The sector is secure and the evacuation order is complete.",
            "The area is stable. Mission objectives are complete.",
            "No further threat is showing in the sector. Operation complete.",
        ),
        "route": ("Final route report: {route}.", "The completed route was {route}.", "Our final corridor was {route}."),
    },
    "alert": {
        "notice": (
            "Priority alert from {source}: {threat}.",
            "Command, a {threat} signature has been detected in {source}.",
            "New incident at {source}. Threat classification is {threat}.",
        ),
        "destination": (
            "The current safe destination is {destination}.",
            "The nearest verified destination is {destination}.",
            "Route planning currently identifies {destination} as the safe zone.",
        ),
    },
}


HERO_LINES: dict[str, dict[str, tuple[str, ...]]] = {
    "tariq_zayn": {
        "opening": ("Director Hale, Magister Tariq Zayn on the dimensional channel.", "Director, Tariq Zayn reporting through the rift relay."),
        "close": ("The route is stable. Awaiting your next instruction.", "Dimensional link remains secure. Over."),
    },
    "elena_reyes": {
        "opening": ("Director Hale, Captain Elena Reyes reporting.", "Director, Captain Reyes here. Field command is in motion."),
        "close": ("My teams are moving now. Reyes out.", "I'll hold the corridor until the last civilian is clear. Over."),
    },
    "nadia_volkov": {
        "opening": ("Director Hale, Nadia Volkov on a secure line.", "Director, Volkov reporting. Signal is clean."),
        "close": ("I'll keep the channel quiet and the route watched. Out.", "No movement goes unseen. Volkov out."),
    },
    "sora_takahashi": {
        "opening": ("Director Hale, Sora Takahashi checking in from recon.", "Director, Sora here. I've got the route mapped."),
        "close": ("Beacon is live. I'll keep feeding you updates. Over.", "Route markers are up. Moving out. Sora out."),
    },
    "marcus_hale": {
        "opening": ("Command channel open. Director Marcus Hale speaking.", "This is Director Marcus Hale. All units, listen closely."),
        "close": ("Hold discipline and keep the channel clear. Hale out.", "Command remains on the line. End transmission."),
    },
    "julian_mercer": {
        "opening": ("Director Hale, Julian Mercer. Aegis is online.", "Director, Mercer here. Aegis systems are green."),
        "close": ("Shield telemetry is holding. Aegis out.", "I'll keep the hardware ahead of the hazard. Over."),
    },
    "kaelen_voss": {
        "opening": ("Director Hale, Commander Kaelen Voss reporting.", "Director, Voss on the breach channel."),
        "close": ("The line will hold. Voss out.", "I'll hold the breach until every evacuee is through. Over."),
    },
}


def _spoken_number(raw: str) -> str:
    number = int(raw)
    small = ("zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
             "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
             "seventeen", "eighteen", "nineteen")
    tens = ("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
    if number < 20:
        return small[number]
    if number < 100:
        return tens[number // 10] + (f"-{small[number % 10]}" if number % 10 else "")
    return str(number)


def clean_for_speech(value: Any, fallback: str = "") -> str:
    """Convert structured labels and technical identifiers into clean spoken language."""
    if value is None:
        return fallback
    if isinstance(value, (list, tuple, set)):
        value = ", then ".join(str(item) for item in value if item is not None)
    text = str(value)
    text = re.sub(r"```[\s\S]*?```", " ", text)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[#>*_~|{}\[\]()]+", " ", text)
    text = re.sub(r"[/\\]+", " ", text)

    def spoken_place(match: re.Match[str]) -> str:
        prefix = match.group(1).replace("_", " ").replace("-", " ")
        suffix = match.group(2)
        return f"{prefix} {_spoken_number(suffix)}"

    text = re.sub(
        r"\b(Haven|Sector|Zone|Dock|Relay|Corridor|Sanctuary|Aster|Nova|Eos|Vesper)[-_](\d+)\b",
        spoken_place, text, flags=re.I,
    )
    text = re.sub(
        r"\b(Nexus|Earth)[-_](Prime|Delta|Theta|Omega)[-_]SYS[-_](\d+)\b",
        lambda m: f"{m.group(1)} {m.group(2)} sector {_spoken_number(m.group(3))}", text, flags=re.I,
    )
    text = re.sub(r"\bSector[-_]([A-Z])\b", lambda m: f"Sector {m.group(1)}", text, flags=re.I)
    text = re.sub(r"\bZone[-_]([A-Z])\b", lambda m: f"Zone {m.group(1)}", text, flags=re.I)
    text = re.sub(r"\bSafe[-_]Zone[-_]([A-Z])\b", lambda m: f"Safe Zone {m.group(1)}", text, flags=re.I)
    text = re.sub(r"\b(?:QUANTUM_STORM|ASTEROID_BARRAGE|RADIATION_FLARE|VOID_RIFT|PLASMA_SURGE|THERMAL_COLLAPSE|SEISMIC_WARNING|BIO_HAZARD|ORBITAL_DEBRIS|METEOR_IMPACT)\b",
                  lambda m: m.group(0).replace("_", " ").lower(), text)
    text = re.sub(r"\b[A-Z0-9]{2,}(?:[-_][A-Z0-9]{2,})+\b", "designated sector", text)
    text = re.sub(r"(?<=\w)-(?=\w)", " ", text)
    text = re.sub(r"\s+", " ", text).strip(" .,:;—–-")
    return text or fallback


def format_civilian_sos(data: Mapping[str, Any]) -> dict[str, str]:
    """Generate a short, urgent civilian radio call from the actual alert facts."""
    source = clean_for_speech(data.get("source_zone"), "the affected sector")
    threat_key = str(data.get("threat_type") or data.get("incident") or "UNKNOWN").upper()
    threat_spoken = {
        "QUANTUM_STORM": "a violent quantum storm",
        "RADIATION_FLARE": "a radiation flare",
        "ASTEROID_BARRAGE": "an orbital debris strike",
        "VOID_RIFT": "a dimensional rift",
        "PLASMA_SURGE": "a plasma surge",
        "THERMAL_COLLAPSE": "a thermal collapse",
        "SEISMIC_WARNING": "a seismic failure",
        "BIO_HAZARD": "a toxic contamination event",
        "ORBITAL_DEBRIS": "an orbital debris strike",
        "METEOR_IMPACT": "a meteor impact",
    }.get(threat_key, clean_for_speech(threat_key, "an unknown threat").lower())
    try:
        count_value = max(1, int(data.get("evacuee_count", data.get("civilian_count", 1))))
    except (TypeError, ValueError):
        count_value = 1
    count = "one person" if count_value == 1 else f"{count_value:,} people"
    note = clean_for_speech(data.get("custom_notes"))
    dock = clean_for_speech(data.get("source_dock"), "the north transit dock")
    scripts = (
        f"Command, please come in! We've got {threat_spoken} tearing through {source}. "
        f"There are {count} here, and the north shelter route is cut off. We're holding at {dock}. "
        "Please send a rescue team fast!",
        f"Command, this is a civilian distress call from {source}. {threat_spoken.capitalize()} is spreading, "
        f"and {count} are waiting at {dock}. We need an evacuation team now. Please respond!",
    )
    seed = f"{source}|{threat_key}|{count_value}|{data.get('mission_id', '')}"
    index = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:8], 16) % len(scripts)
    script = scripts[index]
    if note:
        script += f" {note}"
    return {
        "hero_id": "civilian_sos", "event_type": "alert",
        "event_label": "CIVILIAN DISTRESS CALL", "script": clean_for_speech(script),
        "role": "Civilian distress caller",
    }


def _pick(hero_id: str, event_type: str, field: str, values: tuple[str, ...], data: Mapping[str, Any]) -> str:
    seed = "|".join((hero_id, event_type, field, str(data.get("mission_id", "")),
                     str(data.get("source_zone", "")), str(data.get("destination_zone", "")),
                     str(data.get("evacuee_count", data.get("civilian_count", "")))))
    index = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:8], 16) % len(values)
    return values[index]


def _plural_count(data: Mapping[str, Any]) -> str:
    count = data.get("evacuee_count", data.get("civilian_count"))
    try:
        count_int = int(count)
    except (TypeError, ValueError):
        return "all evacuees"
    return f"{count_int:,} civilians" if count_int != 1 else "one civilian"


def format_briefing(data: Mapping[str, Any]) -> dict[str, str]:
    hero_id = str(data.get("hero_id", ""))
    if hero_id not in HERO_CONFIG_BY_ID:
        raise ValueError(f"UNKNOWN_HERO:{hero_id}")
    event_type = str(data.get("event_type", "evacuation_order")).strip().lower()
    if event_type not in EVENT_LABELS:
        raise ValueError(f"UNKNOWN_EVENT_TYPE:{event_type}")
    config = HERO_CONFIG_BY_ID[hero_id]
    name = str(config["name"])
    callsign = config.get("callsign")
    spoken_name = name if not callsign or "callsign" in name.lower() else f"{name}, callsign {callsign}"

    if data.get("raw_text"):
        script = clean_for_speech(data.get("raw_text"), "Command transmission received.")
        return {"hero_id": hero_id, "event_type": event_type,
                "event_label": EVENT_LABELS[event_type], "script": script}

    opening = _pick(hero_id, event_type, "opening", HERO_LINES[hero_id]["opening"], data)
    closing = _pick(hero_id, event_type, "close", HERO_LINES[hero_id]["close"], data)
    template_event = "status_update" if event_type == "hero_accepted" else "mission_complete" if event_type == "hero_completed" else event_type
    event_bank = EVENT_LINES[template_event]
    source = clean_for_speech(data.get("source_zone"), "the affected sector")
    destination = clean_for_speech(data.get("destination_zone") or data.get("safe_zone"),
                                   "the nearest verified safe zone")
    threat = clean_for_speech(data.get("threat_type") or data.get("incident"),
                              "the active threat").lower()
    route = clean_for_speech(data.get("route_notes"))
    eta = clean_for_speech(data.get("eta"))
    priority = clean_for_speech(data.get("priority"))
    units = clean_for_speech(data.get("assigned_units"))
    count = _plural_count(data)
    custom = clean_for_speech(data.get("custom_notes"))
    role = clean_for_speech(config["role"]).lower()

    def line(key: str, **values: str) -> str:
        choices = event_bank[key]
        template = _pick(hero_id, event_type, key, choices, data)
        return template.format(**values)

    parts = [opening]
    if event_type == "evacuation_order":
        parts.extend((line("context", threat=threat, source=source),
                      line("action", count=count, source=source, destination=destination)))
        if route:
            parts.append(line("route", route=route))
        if priority:
            parts.append(line("priority", priority=priority.lower()))
        if units:
            parts.append(line("units", units=units))
    elif event_type == "dispatch":
        parts.extend((line("assignment", source=source, destination=destination),
                      line("manifest", count=count)))
        if route:
            parts.append(line("route", route=route))
        if eta:
            parts.append(line("eta", eta=eta))
    elif event_type in {"status_update", "hero_accepted"}:
        if event_type == "hero_accepted":
            parts.append(f"I've got the Director's orders. Moving {count} out of {source} and toward {destination} now.")
            if threat:
                parts.append(f"The {threat} corridor is active. I'm monitoring the approach and keeping the extraction moving.")
        else:
            parts.append(line("progress", count=count, source=source, destination=destination))
        if route:
            parts.append(line("route", route=route))
        if eta:
            parts.append(line("eta", eta=eta))
        if priority:
            parts.append(line("priority", priority=priority.lower()))
    elif event_type in {"mission_complete", "hero_completed"}:
        if event_type == "hero_completed":
            parts.append(f"Last transport is clear. {count.capitalize()} reached {destination} safely.")
            parts.append(f"The {threat} incident at {source} is stabilizing. Evacuation is complete; standing by.")
        else:
            parts.extend((line("incident", threat=threat, source=source),
                      line("arrival", count=count.capitalize(), destination=destination),
                      line("secure")))
        if route:
            parts.append(line("route", route=route))
    else:
        parts.extend((line("notice", source=source, threat=threat),
                      line("destination", destination=destination)))

    if custom:
        parts.append(custom)
    parts.append(closing)
    script = " ".join(part.strip() for part in parts if part and part.strip())
    script = clean_for_speech(script, f"{spoken_name} reporting. Command channel clear.")
    return {"hero_id": hero_id, "event_type": event_type,
            "event_label": EVENT_LABELS[event_type], "script": script,
            "role": role}
