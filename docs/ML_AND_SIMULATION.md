# SANCTUARY OS - Simulation, AI/ML and Classical Algorithms

Version: 1.0.2 (canonical)

## A. Non-negotiable simulation rule

The world is an evolving discrete-time simulation, not a static map with manually toggled colours. A single pure function, `step_world(previous_snapshot, scenario_config)`, must be used by:

1. Runtime simulation ticks.
2. Synthetic training-data generation.
3. Deterministic replay and acceptance tests.

Never maintain separate formulas for training and runtime. The same input snapshot, scenario configuration, and seed must produce the same next snapshot.

## B. World model

Canonical initial world: 10 zones (`Z1`-`Z10`), 13 roads (`R1`-`R13`), 3 shelters (`SH1`-`SH3`), and 1 central depot (`D1`). The exact seed is `shared/scenario.json` and must not be re-invented by individual agents.

Each zone contains:

- `hazard_intensity` in [0,1].
- `source_intensity` in [0,1].
- `neighbour_hazard_avg` in [0,1].
- `hazard_trend` in [-1,1].
- `structural_stability` in [0,1].
- `disruption_level` in [0,1].
- `mitigation_level` in [0,1].
- `extra_hazard_intensity` in [0,1], reserved for new crisis hazard classes.
- `population` and `population_density`.

Current status is derived, not independently edited in the database:

- `safe`: hazard < 0.35
- `warning`: 0.35 <= hazard < 0.65
- `dangerous`: hazard >= 0.65

A coordinator override, when present, becomes the effective current status, but it never overwrites the underlying simulated hazard measurement or model prediction.

Roads are undirected for evacuation routing. Blocked roads are excluded from routing. Hazard-neighbour averages use the base adjacency graph even when a road is blocked; a road closure changes access, not physical adjacency.

## C. Deterministic simulation step

All zone updates are simultaneous. Compute every zone's new value from the same immutable tick-t snapshot; do not update one zone and let later zones read that new value in the same tick.

For zone i:

```text
H_next[i] = clamp(
    0.50 * H[i]
  + 0.25 * neighbour_average[i]
  + 0.12 * source_intensity[i]
  + 0.08 * disruption_level[i]
  + 0.08 * extra_hazard_intensity[i]
  + 0.05 * (1 - structural_stability[i])
  - 0.18 * mitigation_level[i],
  0, 1
)

source_next[i] = clamp(0.85 * source_intensity[i], 0, 1)
hazard_trend_next[i] = H_next[i] - H[i]
```

`neighbour_average[i]` is the arithmetic mean of the previous-tick hazard intensities of zones connected by any base road. An isolated zone has neighbour average 0. `clamp(x,0,1)` bounds the value. Event injections modify the inputs (source intensity, extra hazard, disruption, mitigation, population or road status); they do not patch visual output directly.

The simulation must support:

- Start / pause (server-owned scheduler).
- Advance one tick (manual control).
- Configurable tick interval (default 5 seconds; accepted range 1-60 seconds).
- Reset to the exact seed.
- Hazard-source injection, intensity change and mitigation.
- Scenario presets from the Chaos Panel.
- History of actual and predicted zone states.

The scheduled ticker and manual `POST /api/simulation/step` call the same service. Manual step is rejected while automatic simulation is running. Reset always pauses the scheduler.

## D. Model A - next-step zone-risk classifier

Purpose: predict each zone's status for the next simulation tick. This gives the command centre an early-warning view and supplies predicted-risk costs to route planning.

Algorithm: `sklearn.ensemble.RandomForestClassifier` with fixed `random_state=2026`, `class_weight="balanced"`, and a small, reproducible configuration (start with 160 estimators and max depth 10; tune only against held-out scenarios).

Exact feature order (9 floats):

1. `hazard_intensity`
2. `neighbour_hazard_avg`
3. `hazard_trend`
4. `structural_stability`
5. `disruption_level`
6. `population_density`
7. `source_intensity`
8. `mitigation_level`
9. `extra_hazard_intensity`

Target: `next_status` in `safe | warning | dangerous`, determined by applying the status thresholds to `step_world()` output.

Data generation:

- Generate multiple complete trajectories using varied scenario seeds and event schedules.
- For every zone at tick t, capture the nine features and label it with the status produced for tick t+1 by the shared `step_world()` function.
- Split by scenario seed (not random rows) so adjacent rows from the same trajectory cannot leak across training and test partitions.
- Store the generator seed, feature order, model parameters, train/test scenario IDs and metrics in `zone_risk_model.meta.json`.

Evaluation: macro-F1, balanced accuracy, per-class precision/recall, dangerous-zone recall and confusion matrix. Compare to a persistence baseline which predicts the current status at t as the status at t+1. Do not claim the model is better unless measured held-out results support that claim.

Runtime output: `predicted_next_status`, `p_safe`, `p_warning`, `p_dangerous`, and `risk_confidence = max(class probabilities)`. Raw Random Forest probabilities are not guaranteed calibrated; label them as model confidence, not a calibrated real-world probability.

Fallback: persistence prediction (`predicted_next_status = current_status`, derived from hazard intensity without coordinator override) with confidence 0 and explicit `model_a_status="fallback"` banner. The application must still route using `effective_status` (coordinator override if present, otherwise `current_status`) and deterministic risk penalties. For fallback probability fields, return a one-hot vector for the persistence class while keeping `risk_confidence=0` and `model_a_status="fallback"`.

Honesty note: this is a learned surrogate for our deterministic fictional simulator, not a model of real disaster physics.

## E. Model B - SOS urgency recommendation

Purpose: recommend `routine`, `urgent`, or `immediate` priority for a civilian SOS. It is decision support; a coordinator can override it. It must never automatically reject a request or deny assistance.

Algorithm: RandomForestClassifier, fixed seed 2026, balanced classes. Initial 120 estimators, max depth 8; tune only if held-out metrics justify it.

Exact structured feature order (10 numeric values):

1. `group_size` (clipped to 1-50)
2. `injury_level` (0-3)
3. `mobility_limit` (0 or 1)
4. `distance_to_danger_hops` (shortest hop count in the base road graph to any effective-dangerous zone, ignoring blocked-road state for geographic proximity; 10 if none, clipped to 0-10)
5. `medical_flag`
6. `food_flag`
7. `energy_flag`
8. `kw_bleeding`
9. `kw_trapped`
10. `kw_children`

Target labels are generated by this deterministic synthetic policy (not medical guidance):

```text
injury_norm = injury_level / 3
size_norm = min(group_size, 50) / 50
danger_proximity = max(0, 1 - distance_to_danger_hops / 10)
score = 0.30*injury_norm + 0.15*size_norm + 0.15*mobility_limit
      + 0.15*danger_proximity + 0.10*medical_flag + 0.05*food_flag
      + 0.05*energy_flag + 0.02*kw_bleeding + 0.02*kw_trapped
      + 0.01*kw_children
label = immediate if score >= 0.65; urgent if score >= 0.35; else routine
```

This means the model learns to approximate that policy; do not claim it has learned medically validated triage. About 1,200 generated reports plus hand-written edge cases are sufficient for a small demonstration dataset. Split by generation seed. Compare with the deterministic policy baseline using macro-F1 and per-class recall.

Runtime output: suggested priority, triage score, confidence and `needs_manual_review`. Confidence below 0.65 triggers review. The coordinator may set or clear `manual_priority`. Automatic re-planning may raise urgency when conditions worsen, but must not automatically lower an already active priority; only an explicit coordinator override can lower it.

Fallback: apply the documented deterministic triage policy and expose `model_b_status="fallback"` to the UI. The SOS is still accepted and routed.

## F. Routing (classical algorithm; not ML)

Use an undirected NetworkX graph. Remove blocked roads. Remove currently dangerous nodes from traversal, except the SOS origin node so occupants can escape a dangerous zone. A destination shelter cannot be in a dangerous zone and must be operational.

For an edge (u,v):

```text
mean_p_danger = (p_dangerous[u] + p_dangerous[v]) / 2
mean_p_warning = (p_warning[u] + p_warning[v]) / 2
edge_cost = distance_units * (1 + 2.5 * mean_p_danger + 1.0 * mean_p_warning)
```

Predicted danger is a soft penalty; current dangerous intermediate zones and blocked roads are hard exclusions. For each eligible shelter, find a shortest path from the SOS origin to the shelter's zone. Choose minimum total cost; ties break by shelter ID then lexicographic route path. If none exists, return `NO_FEASIBLE_ROUTE`, keep the SOS visible and retry on the next re-plan.

Capacity constraint:

```text
available_capacity = capacity - occupancy - reserved_capacity
reserved_capacity = SUM(group_size for assignments with status in ('assigned','en_route'))
```

Reservations are derived from assignments in the same write transaction; no separately editable reservation counter exists. Shelter status is derived: `compromised` if operational status is compromised; otherwise `full` if available capacity <= 0; otherwise `open`.

Route stickiness:

- `en_route` assignments keep their existing route while every remaining road is open, every remaining zone is traversable and the destination shelter remains open and valid.
- If the current route becomes invalid, reroute immediately.
- `assigned` but not `en_route` assignments may move to a new route if the existing route becomes invalid or the new route cost is < 0.75 * current route cost.
- Coordinator-pinned assignments remain pinned while feasible.

## G. Resource allocation (classical algorithm; not ML)

Per-shelter target stock for each resource k. Include people already assigned/en-route because those groups consume supplies on arrival:

`target[i,k] = max(minimum_target_stock[k], (occupancy[i] + reserved_capacity[i]) * target_stock_per_occupant[k])`

`need[i,k] = max(0, target[i,k] - current_stock[i,k])`

For each resource, take the available quantity from the central depot. Repeatedly allocate one unit to the shelter with the highest `remaining_need[i,k] * (1 + predicted_danger_probability[i])`, with shelter-ID lexical tie-break. Stop when the depot reserve is exhausted or all needs are satisfied. Never allocate more than a shelter's need. Return an allocation preview first; mutate depot and shelter stock only when `commit=true` and `expected_state_version` still matches.

Fairness metric: for each shelter with positive need, `x_i = allocated_i / need_i`. Compute Jain's index `(sum(x_i)^2) / (n * sum(x_i^2))`. If no shelter has a need, report 1.0. If there is a shortage and every shelter receives zero, report 0.0 by documented operational convention. Display total need, total allocated and fulfillment alongside the index: fairness alone does not measure sufficiency.
