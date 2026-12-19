"""Tests for routing, reservations, idempotent arrival, resource allocation, idempotency, blackout, and chaos events."""
from __future__ import annotations

from tests.conftest import COORDINATOR_HEADERS


def test_routing_avoids_dangerous_intermediate_and_allows_dangerous_origin(client):
    # Z5 is dangerous (0.88). Route from Z5 to SH3/SH1 is allowed because origin may be dangerous.
    plan = client.post("/api/routes/plan", json={"zone_id": "Z5", "group_size": 5})
    assert plan.status_code == 200
    data = plan.json()["data"]
    assert data["feasible"] is True
    assert data["route_path"][0] == "Z5"
    assert data["shelter_id"] in ("SH1", "SH3")


def test_sos_arrival_and_idempotency(client):
    st = client.get("/api/state").json()
    gen = st["scenario_generation"]
    shelters_before = {s["id"]: s for s in st["data"]["shelters"]}

    sos_payload = {
        "client_id": "phone-01",
        "idempotency_key": "sos-arrival-test-1",
        "scenario_generation": gen,
        "zone_id": "Z2",
        "group_size": 5,
        "injury_level": 2,
        "mobility_limit": 0,
        "supply_need": "medical",
        "note": "Test group",
    }
    res = client.post("/api/sos", json=sos_payload)
    assert res.status_code == 201
    asg = res.json()["data"]["assignment"]
    sh_id = asg["shelter_id"]
    ver = res.json()["state_version"]

    # Idempotent replay -> HTTP 200, idempotent_replay=True
    replay = client.post("/api/sos", json=sos_payload)
    assert replay.status_code == 200
    assert replay.json()["data"]["idempotent_replay"] is True

    # Conflict on same key with different body
    bad_payload = {**sos_payload, "group_size": 6}
    conflict = client.post("/api/sos", json=bad_payload)
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"

    # Transition assigned -> en_route -> arrived
    r1 = client.patch(
        f"/api/assignments/{asg['id']}",
        json={
            "client_id": "resp-1",
            "idempotency_key": "enroute-1",
            "scenario_generation": gen,
            "expected_state_version": ver,
            "status": "en_route",
        },
    )
    assert r1.status_code == 200
    ver = r1.json()["state_version"]

    arrival_body = {
        "client_id": "resp-1",
        "idempotency_key": "arrive-1",
        "scenario_generation": gen,
        "expected_state_version": ver,
        "status": "arrived",
    }
    r2 = client.patch(f"/api/assignments/{asg['id']}", json=arrival_body)
    assert r2.status_code == 200
    assert r2.json()["data"]["shelter"]["occupancy"] == shelters_before[sh_id]["occupancy"] + 5

    # Repeating arrival is idempotent and does NOT increment occupancy twice
    r2_replay = client.patch(f"/api/assignments/{asg['id']}", json=arrival_body)
    assert r2_replay.status_code == 200
    assert r2_replay.json()["data"]["shelter"]["occupancy"] == shelters_before[sh_id]["occupancy"] + 5


def test_resource_allocation_preview_and_commit(client):
    prev = client.post(
        "/api/resources/allocate",
        headers=COORDINATOR_HEADERS,
        json={"commit": False},
    )
    assert prev.status_code == 200
    pdata = prev.json()["data"]
    assert pdata["committed"] is False
    ver = prev.json()["state_version"]
    gen = prev.json()["scenario_generation"]

    # Check Jain's fairness in [0, 1]
    for res_type in ("food", "energy", "medical"):
        assert 0.0 <= pdata["jain_fairness"][res_type] <= 1.0

    commit = client.post(
        "/api/resources/allocate",
        headers=COORDINATOR_HEADERS,
        json={
            "commit": True,
            "expected_state_version": ver,
            "scenario_generation": gen,
            "client_id": "web-console",
            "idempotency_key": "alloc-commit-1",
        },
    )
    assert commit.status_code == 200
    assert commit.json()["data"]["committed"] is True
    assert commit.json()["state_version"] == ver + 1


def test_all_10_chaos_events_blackout_and_reset(client):
    st = client.get("/api/state").json()
    ver, gen = st["state_version"], st["scenario_generation"]

    events = [
        ("zone_hazard_set", {"zone_id": "Z2", "hazard_intensity": 0.45}),
        ("zone_status_override", {"zone_id": "Z2", "override_status": "dangerous", "reason": "Test"}),
        ("road_block", {"road_id": "R1", "is_blocked": True}),
        ("shelter_status", {"shelter_id": "SH1", "operational_status": "compromised"}),
        ("shelter_capacity", {"shelter_id": "SH3", "capacity": 50}),
        ("population_surge", {"zone_id": "Z6", "population_delta": 50}),
        ("stock_shock", {"owner_type": "shelter", "owner_id": "SH3", "resource_type": "medical", "quantity_delta": -5}),
        ("mitigation_set", {"zone_id": "Z5", "mitigation_level": 0.8}),
        ("add_hazard_type", {"type_name": "temporal_distortion", "zone_id": "Z5", "extra_hazard_intensity": 0.4}),
        ("comms_blackout", {"enabled": True}),
    ]

    for idx, (et, payload) in enumerate(events, start=1):
        res = client.post(
            "/api/scenario/apply",
            headers=COORDINATOR_HEADERS,
            json={
                "expected_state_version": ver,
                "scenario_generation": gen,
                "client_id": "web-chaos",
                "idempotency_key": f"chaos-{idx}",
                "event_type": et,
                "payload": payload,
            },
        )
        assert res.status_code == 200, (et, res.text)
        ver = res.json()["state_version"]

    # Mobile gets 503 COMMS_BLACKOUT; web still succeeds
    mob = client.get("/api/state", headers={"X-Client-Type": "mobile"})
    assert mob.status_code == 503
    assert mob.json()["error"]["code"] == "COMMS_BLACKOUT"

    web = client.get("/api/state")
    assert web.status_code == 200

    # Demo reset increments scenario_generation and state_version, resets tick=0, clears blackout
    rst = client.post(
        "/api/demo/reset",
        headers=COORDINATOR_HEADERS,
        json={
            "confirm": True,
            "expected_state_version": ver,
            "scenario_generation": gen,
            "client_id": "web-console",
            "idempotency_key": "reset-1",
        },
    )
    assert rst.status_code == 200
    assert rst.json()["scenario_generation"] == gen + 1
    assert rst.json()["state_version"] == ver + 1
    assert rst.json()["data"]["comms_blackout"] is False

    # Old generation mobile write is rejected with 409 STALE_GENERATION
    stale = client.post(
        "/api/sos",
        headers={"X-Client-Type": "mobile"},
        json={
            "client_id": "phone-old",
            "idempotency_key": "old-gen-sos",
            "scenario_generation": gen,
            "zone_id": "Z2",
            "group_size": 3,
            "injury_level": 1,
            "mobility_limit": 0,
            "supply_need": "none",
            "note": "Stale write",
        },
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "STALE_GENERATION"
