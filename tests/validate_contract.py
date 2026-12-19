"""Structural contract checks; run with python tests/validate_contract.py."""
from __future__ import annotations
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT / "shared" / "schema.sql"
SCENARIO = ROOT / "shared" / "scenario.json"


def main() -> None:
    scenario = json.loads(SCENARIO.read_text(encoding="utf-8"))
    con = sqlite3.connect(":memory:")
    con.execute("PRAGMA foreign_keys=ON")
    con.executescript(SCHEMA.read_text(encoding="utf-8"))

    # Map bounds and unique IDs.
    width, height = scenario["map"]["width"], scenario["map"]["height"]
    zones = scenario["zones"]
    zone_ids = {z["id"] for z in zones}
    assert len(zones) == 10 and len(zone_ids) == 10
    assert all(0 <= z["x"] <= width and 0 <= z["y"] <= height for z in zones), "zone outside SVG map bounds"
    roads = scenario["roads"]
    road_ids = {r["id"] for r in roads}
    assert len(roads) == 13 and len(road_ids) == 13
    assert all(r["from_zone_id"] in zone_ids and r["to_zone_id"] in zone_ids for r in roads)
    shelters = scenario["shelters"]
    assert len(shelters) == 3
    assert all(s["zone_id"] in zone_ids for s in shelters)
    assert len(scenario["depots"]) == 1

    # Seed a tiny copy to exercise foreign keys and derived capacity view.
    con.execute("INSERT INTO scenario_state (id, scenario_id, scenario_generation, state_version, simulation_tick, simulation_running, tick_interval_ms, comms_blackout, model_a_status, model_b_status, scenario_config_json, last_reset_at, updated_at) VALUES (1, ?, 1, 1, 0, 0, 5000, 0, 'fallback', 'fallback', '{}', '2026-12-19T00:00:00Z', '2026-12-19T00:00:00Z')", (scenario["scenario_id"],))
    for z in zones:
        con.execute("INSERT INTO zones (id,name,x,y,population,population_density,hazard_intensity,source_intensity,neighbour_hazard_avg,hazard_trend,structural_stability,disruption_level,mitigation_level,extra_hazard_intensity,override_status,predicted_next_status,p_safe,p_warning,p_dangerous,risk_confidence,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (z["id"],z["name"],z["x"],z["y"],z["population"],z["population_density"],z["hazard_intensity"],z["source_intensity"],z["neighbour_hazard_avg"],z["hazard_trend"],z["structural_stability"],z["disruption_level"],z["mitigation_level"],z["extra_hazard_intensity"],None,"safe",1.0,0.0,0.0,0.0,"2026-12-19T00:00:00Z"))
    for r in roads:
        con.execute("INSERT INTO roads (id,from_zone_id,to_zone_id,distance_units,is_blocked,updated_at) VALUES (?,?,?,?,?,?)", (r["id"],r["from_zone_id"],r["to_zone_id"],r["distance_units"],int(r["is_blocked"]),"2026-12-19T00:00:00Z"))
    for sh in shelters:
        con.execute("INSERT INTO shelters (id,name,zone_id,capacity,occupancy,operational_status,food_stock,energy_stock,medical_stock,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)", (sh["id"],sh["name"],sh["zone_id"],sh["capacity"],sh["occupancy"],sh["operational_status"],sh["food_stock"],sh["energy_stock"],sh["medical_stock"],"2026-12-19T00:00:00Z"))
    for d in scenario["depots"]:
        con.execute("INSERT INTO depots (id,name,food_stock,energy_stock,medical_stock,updated_at) VALUES (?,?,?,?,?,?)", (d["id"],d["name"],d["food_stock"],d["energy_stock"],d["medical_stock"],"2026-12-19T00:00:00Z"))

    # Derived capacity view must agree with seed values.
    rows = con.execute("SELECT shelter_id, reserved_capacity, available_capacity, over_capacity_commitment, derived_status FROM shelter_capacity_summary ORDER BY shelter_id").fetchall()
    assert len(rows) == 3
    assert all(r[1] == 0 for r in rows)
    status_by_id = {r[0]: (r[2], r[3], r[4]) for r in rows}
    assert status_by_id["SH2"] == (0, 0, "full"), status_by_id

    # Exercise a reservation and the derived capacity view.
    con.execute("INSERT INTO sos_reports (id,client_id,idempotency_key,scenario_generation,zone_id,group_size,injury_level,predicted_priority,triage_score,triage_confidence,effective_priority,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", ("SOS-T1","device-a","same-key",1,"Z6",20,1,"urgent",0.4,0.8,"urgent","2026-12-19T00:00:00Z","2026-12-19T00:00:00Z"))
    con.execute("INSERT INTO assignments (id,sos_id,shelter_id,group_size,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)", ("ASG-T1","SOS-T1","SH1",20,"assigned","2026-12-19T00:00:00Z","2026-12-19T00:00:00Z"))
    sh1 = con.execute("SELECT reserved_capacity, available_capacity FROM shelter_capacity_summary WHERE shelter_id='SH1'").fetchone()
    assert sh1 == (20, 45), sh1
    con.execute("UPDATE shelters SET capacity=60 WHERE id='SH1'")
    over = con.execute("SELECT available_capacity, over_capacity_commitment, derived_status FROM shelter_capacity_summary WHERE shelter_id='SH1'").fetchone()
    assert over == (0, 1, "full"), over

    # Idempotency keys are namespaced by client identity.
    con.execute("INSERT INTO idempotency_keys (client_id,idempotency_key,scenario_generation,request_hash,response_status,response_json,created_at) VALUES (?,?,?,?,?,?,?)", ("device-a","shared-key",1,"hash-a",201,"{}","2026-12-19T00:00:00Z"))
    con.execute("INSERT INTO idempotency_keys (client_id,idempotency_key,scenario_generation,request_hash,response_status,response_json,created_at) VALUES (?,?,?,?,?,?,?)", ("device-b","shared-key",1,"hash-b",201,"{}","2026-12-19T00:00:00Z"))

    # Verify that the baseline graph has the intended isolated-outpost fixture only.
    adjacency = {zid: set() for zid in zone_ids}
    for r in roads:
        if not r["is_blocked"]:
            adjacency[r["from_zone_id"]].add(r["to_zone_id"])
            adjacency[r["to_zone_id"]].add(r["from_zone_id"])
    seen = {"Z1"}
    stack = ["Z1"]
    while stack:
        u = stack.pop()
        for v in adjacency[u] - seen:
            seen.add(v); stack.append(v)
    assert seen == set(f"Z{i}" for i in range(1, 10)), (seen, zone_ids)
    assert "Z10" not in seen, "Z10 must remain isolated by the intentionally blocked R13 fixture"
    assert any(r["id"] == "R13" and r["is_blocked"] for r in roads)

    con.close()
    print("CONTRACT_VALIDATION_OK: schema executes; seed dimensions/bounds/references pass; shelter reservations and over-capacity view work; idempotency is client-scoped; graph fixtures pass.")


if __name__ == "__main__":
    main()
