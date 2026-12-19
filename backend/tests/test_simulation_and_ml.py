"""Tests for schema seeding, deterministic simulation, ML models, and fallback."""
from __future__ import annotations

import json
from copy import deepcopy
from pathlib import Path

from app.config import ML_ARTIFACTS_DIR, SCENARIO_PATH
from app.ml.inference import ModelRegistry
from app.services.simulation import step_world
from tests.conftest import COORDINATOR_HEADERS


def test_seed_state_and_fixtures(client):
    health = client.get("/api/health").json()
    assert health["data"]["status"] == "ok"
    assert health["data"]["model_a_status"] == "active"
    assert health["data"]["model_b_status"] == "active"
    assert health["state_version"] == 1
    assert health["scenario_generation"] == 1

    state = client.get("/api/state").json()["data"]
    assert len(state["zones"]) == 10
    assert len(state["roads"]) == 13
    assert len(state["shelters"]) == 3
    assert len(state["depots"]) == 1
    assert len(state["sos_reports"]) == 2

    # SH2 starts full, R6 & R13 blocked
    shelters = {s["id"]: s for s in state["shelters"]}
    assert shelters["SH2"]["shelter_status"] == "full"
    assert shelters["SH2"]["available_capacity"] == 0

    roads = {r["id"]: r for r in state["roads"]}
    assert roads["R6"]["is_blocked"] is True
    assert roads["R13"]["is_blocked"] is True

    # Z10 isolated -> preview route returns 409 NO_FEASIBLE_ROUTE
    plan = client.post("/api/routes/plan", json={"zone_id": "Z10", "group_size": 5})
    assert plan.status_code == 409
    assert plan.json()["error"]["code"] == "NO_FEASIBLE_ROUTE"


def test_step_world_determinism_and_simultaneity():
    scenario = json.loads(SCENARIO_PATH.read_text(encoding="utf-8"))
    snap = {"zones": deepcopy(scenario["zones"]), "roads": deepcopy(scenario["roads"]), "simulation_tick": 0}
    s1 = step_world(snap, scenario)
    s2 = step_world(snap, scenario)
    assert s1 == s2
    assert s1["simulation_tick"] == 1
    # Ensure input snapshot was not mutated
    assert snap["zones"][0]["hazard_intensity"] == scenario["zones"][0]["hazard_intensity"]


def test_ml_artifacts_metrics_and_fallback(tmp_path: Path):
    metrics_file = ML_ARTIFACTS_DIR / "metrics.json"
    assert metrics_file.exists()
    metrics = json.loads(metrics_file.read_text(encoding="utf-8"))
    assert metrics["model_a"]["metrics"]["macro_f1"] > 0.75
    assert metrics["model_b"]["metrics"]["macro_f1"] > 0.85

    # Missing artifacts -> graceful fallback
    fallback_reg = ModelRegistry(artifacts_dir=tmp_path / "empty")
    assert fallback_reg.model_a_status == "fallback"
    assert fallback_reg.model_b_status == "fallback"
    pred_a = fallback_reg.predict_zone_risk({"hazard_intensity": 0.70})
    assert pred_a["predicted_next_status"] == "dangerous"
    assert pred_a["risk_confidence"] == 0.0
    assert pred_a["p_dangerous"] == 1.0


def test_simulation_step_and_history_recording(client):
    st = client.get("/api/state").json()
    ver, gen = st["state_version"], st["scenario_generation"]

    r = client.post(
        "/api/simulation/step",
        headers=COORDINATOR_HEADERS,
        json={
            "expected_state_version": ver,
            "scenario_generation": gen,
            "client_id": "test-web",
            "idempotency_key": "step-1",
        },
    )
    assert r.status_code == 200
    assert r.json()["data"]["to_tick"] == 1

    hist = client.get("/api/simulation/history?limit=20").json()["data"]["history"]
    assert len(hist) == 10
    assert all(h["from_tick"] == 0 and h["to_tick"] == 1 for h in hist)
