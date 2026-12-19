"""Synthetic dataset generator for Model A (zone risk) and Model B (SOS triage).

Uses the exact shared `step_world()` function and deterministic triage policy.
Splits strictly by scenario/generator seed (never random row splits).
"""
from __future__ import annotations

import json
import random
from copy import deepcopy
from pathlib import Path
from typing import Any

from app.config import ML_ARTIFACTS_DIR, SCENARIO_PATH
from app.ml.features import (
    deterministic_triage_policy,
    extract_model_a_features,
    extract_model_b_features,
)
from app.services.simulation import (
    build_base_adjacency,
    clamp,
    compute_neighbour_averages,
    derive_zone_status,
    step_world,
)


TRAIN_SCENARIO_SEEDS = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112]
TEST_SCENARIO_SEEDS = [201, 202, 203, 204]

MODEL_B_TRAIN_SEED = 301
MODEL_B_TEST_SEED = 401


def _randomize_initial_snapshot(
    base_scenario: dict[str, Any], rng: random.Random
) -> dict[str, Any]:
    """Create a varied scenario snapshot preserving topology while perturbing physical states."""
    snap = {
        "zones": deepcopy(base_scenario["zones"]),
        "roads": deepcopy(base_scenario["roads"]),
        "simulation_tick": 0,
    }
    for z in snap["zones"]:
        z["hazard_intensity"] = clamp(rng.uniform(0.02, 0.92))
        z["source_intensity"] = clamp(rng.uniform(0.0, 0.90))
        z["structural_stability"] = clamp(rng.uniform(0.15, 0.98))
        z["disruption_level"] = clamp(rng.uniform(0.0, 0.90))
        z["mitigation_level"] = clamp(rng.uniform(0.0, 0.70))
        z["extra_hazard_intensity"] = clamp(
            rng.choice([0.0, 0.0, 0.0, rng.uniform(0.1, 0.8)])
        )
        z["hazard_trend"] = clamp(rng.uniform(-0.25, 0.35), -1.0, 1.0)

    # Recompute consistent initial neighbour_hazard_avg
    adj = build_base_adjacency([z["id"] for z in snap["zones"]], snap["roads"])
    haz_map = {z["id"]: z["hazard_intensity"] for z in snap["zones"]}
    nbr_avg = compute_neighbour_averages(haz_map, adj)
    for z in snap["zones"]:
        z["neighbour_hazard_avg"] = nbr_avg[z["id"]]
        z["current_status"] = derive_zone_status(z["hazard_intensity"])
        z["effective_status"] = z["current_status"]
    return snap


def _inject_random_event(snap: dict[str, Any], rng: random.Random) -> None:
    """Inject realistic crisis/mitigation events mid-trajectory."""
    z = rng.choice(snap["zones"])
    event_kind = rng.choice(["hazard_spike", "mitigation", "extra_hazard", "disruption"])
    if event_kind == "hazard_spike":
        z["hazard_intensity"] = clamp(z["hazard_intensity"] + rng.uniform(0.15, 0.45))
        z["source_intensity"] = clamp(z["source_intensity"] + rng.uniform(0.1, 0.4))
    elif event_kind == "mitigation":
        z["mitigation_level"] = clamp(rng.uniform(0.3, 0.95))
    elif event_kind == "extra_hazard":
        z["extra_hazard_intensity"] = clamp(rng.uniform(0.2, 0.85))
    elif event_kind == "disruption":
        z["disruption_level"] = clamp(rng.uniform(0.3, 0.95))

    adj = build_base_adjacency([zz["id"] for zz in snap["zones"]], snap["roads"])
    haz_map = {zz["id"]: zz["hazard_intensity"] for zz in snap["zones"]}
    nbr_avg = compute_neighbour_averages(haz_map, adj)
    for zz in snap["zones"]:
        zz["neighbour_hazard_avg"] = nbr_avg[zz["id"]]


def generate_model_a_rows(
    base_scenario: dict[str, Any], seeds: list[int], steps_per_trajectory: int = 25
) -> list[dict[str, Any]]:
    """Generate Model A training/test rows via `step_world()`."""
    rows: list[dict[str, Any]] = []
    for seed in seeds:
        rng = random.Random(seed)
        # Run 2 trajectories per seed: one starting near canonical, one fully randomized
        for traj_idx in range(2):
            if traj_idx == 0:
                snap = {
                    "zones": deepcopy(base_scenario["zones"]),
                    "roads": deepcopy(base_scenario["roads"]),
                    "simulation_tick": 0,
                }
                for z in snap["zones"]:
                    z["hazard_intensity"] = clamp(
                        z["hazard_intensity"] + rng.uniform(-0.1, 0.25)
                    )
                adj = build_base_adjacency([z["id"] for z in snap["zones"]], snap["roads"])
                nbr_avg = compute_neighbour_averages(
                    {z["id"]: z["hazard_intensity"] for z in snap["zones"]}, adj
                )
                for z in snap["zones"]:
                    z["neighbour_hazard_avg"] = nbr_avg[z["id"]]
            else:
                snap = _randomize_initial_snapshot(base_scenario, rng)

            for step in range(steps_per_trajectory):
                if step > 0 and rng.random() < 0.35:
                    _inject_random_event(snap, rng)
                next_snap = step_world(snap, base_scenario)
                next_by_id = {nz["id"]: nz for nz in next_snap["zones"]}
                for z in snap["zones"]:
                    nz = next_by_id[z["id"]]
                    rows.append(
                        {
                            "seed": seed,
                            "features": extract_model_a_features(z),
                            "current_status": derive_zone_status(
                                z["hazard_intensity"],
                                base_scenario.get("simulation", {}).get("thresholds"),
                            ),
                            "label": nz["current_status"],
                        }
                    )
                snap = next_snap
    return rows


def generate_model_b_rows(seed: int, count: int, include_edge_cases: bool = False) -> list[dict[str, Any]]:
    """Generate synthetic SOS reports and label them with the deterministic policy."""
    rng = random.Random(seed)
    rows: list[dict[str, Any]] = []
    supply_choices = ["none", "food", "energy", "medical", "all"]
    notes_pool = [
        "Need evacuation route",
        "Person bleeding heavily near bridge",
        "Trapped under collapsed concrete",
        "Family with two children waiting",
        "Elderly resident, trapped and bleeding, children present",
        "Low power and food",
        "Minor sprain",
        "",
    ]

    for _ in range(count):
        sos = {
            "group_size": rng.choice([rng.randint(1, 10), rng.randint(1, 50), 50]),
            "injury_level": rng.randint(0, 3),
            "mobility_limit": rng.choice([0, 1]),
            "supply_need": rng.choice(supply_choices),
            "note": rng.choice(notes_pool),
        }
        hops = rng.choice([0, 1, 2, 3, 4, 5, 7, 10])
        feats = extract_model_b_features(sos, hops)
        label, score = deterministic_triage_policy(feats)
        rows.append({"seed": seed, "features": feats, "label": label, "score": score})

    if include_edge_cases:
        edge_cases = [
            # Minimal routine
            ({"group_size": 1, "injury_level": 0, "mobility_limit": 0, "supply_need": "none", "note": ""}, 10),
            # Max immediate
            ({"group_size": 50, "injury_level": 3, "mobility_limit": 1, "supply_need": "all", "note": "bleeding trapped children"}, 0),
            # Boundary urgent
            ({"group_size": 15, "injury_level": 1, "mobility_limit": 1, "supply_need": "food", "note": ""}, 5),
            # Boundary immediate without injury=3
            ({"group_size": 45, "injury_level": 2, "mobility_limit": 1, "supply_need": "medical", "note": "trapped"}, 0),
            # Isolated dangerous origin
            ({"group_size": 10, "injury_level": 2, "mobility_limit": 0, "supply_need": "medical", "note": "bleeding"}, 0),
        ]
        for sos, hops in edge_cases:
            feats = extract_model_b_features(sos, hops)
            label, score = deterministic_triage_policy(feats)
            rows.append({"seed": seed, "features": feats, "label": label, "score": score})

    return rows


def main(output_dir: Path | None = None) -> dict[str, Any]:
    """Generate and persist train/test datasets to backend/app/ml/artifacts/datasets.json."""
    out = output_dir or ML_ARTIFACTS_DIR
    out.mkdir(parents=True, exist_ok=True)
    scenario = json.loads(SCENARIO_PATH.read_text(encoding="utf-8"))

    model_a_train = generate_model_a_rows(scenario, TRAIN_SCENARIO_SEEDS)
    model_a_test = generate_model_a_rows(scenario, TEST_SCENARIO_SEEDS)
    model_b_train = generate_model_b_rows(MODEL_B_TRAIN_SEED, count=1200, include_edge_cases=True)
    model_b_test = generate_model_b_rows(MODEL_B_TEST_SEED, count=350, include_edge_cases=True)

    dataset = {
        "model_a": {
            "train_seeds": TRAIN_SCENARIO_SEEDS,
            "test_seeds": TEST_SCENARIO_SEEDS,
            "train": model_a_train,
            "test": model_a_test,
        },
        "model_b": {
            "train_seed": MODEL_B_TRAIN_SEED,
            "test_seed": MODEL_B_TEST_SEED,
            "train": model_b_train,
            "test": model_b_test,
        },
    }
    dataset_path = out / "datasets.json"
    dataset_path.write_text(json.dumps(dataset, indent=2), encoding="utf-8")
    print(
        f"Generated datasets -> {dataset_path} | "
        f"Model A: {len(model_a_train)} train / {len(model_a_test)} test | "
        f"Model B: {len(model_b_train)} train / {len(model_b_test)} test"
    )
    return dataset


if __name__ == "__main__":
    main()
