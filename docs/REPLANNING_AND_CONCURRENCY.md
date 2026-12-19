# SANCTUARY OS - Replanning, Reservations and Concurrency v1.0.2

This document is normative and supplements `shared/openapi_spec.md` and `shared/schema.sql`.

## 1. Transaction boundary

Every mutation that can affect world state, route validity, shelter capacity, SOS priority, resources or simulation runs inside one SQLite `BEGIN IMMEDIATE` transaction. The mutation, `replan_all()` (when applicable), event log write and single `state_version` increment commit together. If any part fails, the whole transaction rolls back and `state_version` does not change.

Use one Uvicorn worker. SQLite is configured with foreign keys ON, WAL mode and `busy_timeout=5000`. The server-owned simulation scheduler is a single FastAPI lifespan task guarded by one `asyncio.Lock`; all scheduled ticks and manual writes still enter the same database transaction path.

## 2. Replan trigger list

Call `replan_all(reason, changed_ids)` after:

- a completed simulation step;
- a scenario/Chaos Panel event that changes zones, roads, shelters, population, stock or communications;
- a newly created SOS;
- an approved hazard report;
- a zone override change;
- a coordinator priority override;
- an assignment cancellation or status transition that affects a reservation;
- a shelter occupancy correction or shelter operational/capacity change.

Do not call it for read-only route previews or resource-allocation previews.

## 3. Exact replan sequence

Within the same transaction:

1. Read one consistent snapshot of all zones, roads, shelters, active SOS reports and assignments.
2. Derive each zone's `current_status` from `hazard_intensity`: safe < 0.35; warning >= 0.35 and < 0.65; dangerous >= 0.65. Derive `effective_status = override_status` when non-null, otherwise `current_status`.
3. Run Model A on raw physical features. Store `predicted_next_status`, `p_safe`, `p_warning`, `p_dangerous` and `risk_confidence`. On model failure use persistence fallback, preserve one-hot fallback class probabilities, set confidence 0 and expose `model_a_status=fallback`.
4. Recompute SOS triage. Keep the raw recommendation in `predicted_priority`. Compute `effective_priority` without silent downgrades: for an active SOS, retain the more urgent of its previous effective priority and the new recommendation; an explicit coordinator override is considered, but a new hazard may escalate above it. Only a coordinator may lower or clear an active priority.
5. Build an undirected graph from base roads, excluding `is_blocked=true`. Current dangerous intermediate zones are excluded; a dangerous SOS origin is allowed so people can leave it. A shelter in a dangerous effective zone or with `operational_status=compromised` is not a destination. Predicted risk is a soft edge penalty, not a hard exclusion.
6. Build an in-memory shelter-capacity ledger from `capacity - occupancy` (not from the SQL view's total reserved value). First process only existing `en_route` assignments: retain and subtract the group size for each still-feasible en-route commitment. This preserves people already moving and avoids counting the same reservation twice. If preserved en-route commitments exceed capacity after a crisis capacity reduction, set the ledger to zero for new admissions, set `over_capacity_commitment=true` in the derived capacity view, and raise a coordinator alert.
7. For en-route assignments whose remaining road, intermediate zone or destination becomes invalid, calculate a replacement route first. If no route exists, set assignment status `no_route`, SOS status `unroutable`, clear the old shelter reservation and raise a critical coordinator alert. Never hide the SOS.
8. Process all other active SOS, including existing `assigned` (not yet en-route) requests, in order: `effective_priority` immediate, urgent, routine; then `created_at` ascending; then `id` ascending. Their old assigned reservations are NOT pre-subtracted from the ledger; each is evaluated once and re-reserved only after the route/shelter decision. Choose the feasible shelter with minimum Dijkstra cost; ties break by shelter ID, then lexicographic `route_path`.
9. An existing `assigned` (not yet en-route) assignment keeps its route if it remains feasible and its shelter has enough ledger capacity, unless a new route cost is strictly less than `0.75 * existing_total_cost`. A `pinned_by_coordinator=true` assignment remains unchanged while feasible. Safety invalidation always overrides stickiness/pinning.
10. Create or update the assignment, update SOS status, and subtract its `group_size` from the in-memory ledger exactly once. A route with no feasible destination becomes an explicit `no_route` assignment and `unroutable` SOS.
11. Recompute shelter capacity view, resource shortage indicators, and alert/event records. The SQL view derives all active reservations after assignment updates. Do not automatically commit resource transfers as part of routing; resource allocation is a separate preview/commit action.
12. Return a `ReplanSummary` containing changed routes, no-route items, escalated priorities, shelter pressure and alert IDs. The outer transaction increments `state_version` exactly once.

## 4. Route cost and deterministic tie-breaking

For every traversable undirected edge (u,v):

`mean_p_danger = (p_dangerous[u] + p_dangerous[v]) / 2`

`mean_p_warning = (p_warning[u] + p_warning[v]) / 2`

`edge_cost = distance_units * (1 + 2.5 * mean_p_danger + 1.0 * mean_p_warning)`

Blocked roads and dangerous current intermediate zones are hard exclusions. The SOS origin may be dangerous. A shelter's zone must not be dangerous and the shelter must be operationally open with available capacity. Predicted danger increases cost but does not itself remove a zone. If Model A is in fallback, routing still uses current effective status and fallback class probabilities.

## 5. Assignment lifecycle and capacity accounting

- `assigned`: shelter reservation is active.
- `en_route`: shelter reservation is active; route is sticky while valid.
- `arrived`: reservation is released and shelter occupancy is increased exactly once.
- `no_route`: no shelter reservation is active; SOS remains visible and is retried after the next re-plan.
- `cancelled`: reservation is released.

The `shelter_capacity_summary` SQL view derives `reserved_capacity` from assignments with status `assigned` or `en_route`. Do not add a mutable `reserved_capacity` database column or let clients submit it.

A capacity reduction may make `occupancy + reserved_capacity > capacity`. Actual occupancy and existing en-route commitments are facts and must not be silently decremented. Display `over_capacity_commitment=true`, set available capacity to zero, reject all new reservations, and let coordinators resolve the exception.

## 6. Idempotency and generation ordering

For every idempotent write:

1. Canonicalise the HTTP method, normalized path and request JSON together, then compute SHA-256. This prevents the same client key from being replayed against a different endpoint.
2. Look up `(client_id, idempotency_key)` before generation validation.
3. If the key exists and request hash matches, replay the stored HTTP status/body without side effects or version increment.
4. If the key exists but hash differs, return `409 IDEMPOTENCY_CONFLICT`.
5. If no key exists and `scenario_generation` differs from current generation, return `409 STALE_GENERATION`.
6. Apply optimistic `expected_state_version` checks where required by the API mutation matrix.
7. Apply mutation, write idempotency result and commit atomically.

This ordering allows a client to safely retry a reset after losing its response, while preventing queued old-generation SOS requests from reappearing in the new scenario.

## 7. Simulation scheduler concurrency

- Default interval: 5,000 ms; allowed 1,000-60,000 ms.
- One FastAPI lifespan scheduler task per process; run Uvicorn with `--workers 1`.
- The scheduler calls the exact same `step_world()` service used by manual stepping.
- Manual `POST /api/simulation/step` is allowed only while paused.
- A tick snapshots all zone values before computing any next value; updates are simultaneous, never in-place sequential propagation.
- `scenario_generation` scopes simulation history; `simulation_tick` resets to 0 on reset; `state_version` never resets.
- Reset pauses the scheduler before replacing scenario data.

## 8. Simulation prediction history

Before advancing from tick t to t+1, each zone's stored `predicted_next_status` is the prediction for t+1. Compute the new physical state with `step_world()`, derive the actual status at t+1, write one `simulation_history` row containing the old prediction and actual outcome, then compute the prediction for t+2. This is the only valid predicted-versus-actual comparison. Training labels are generated by the same step function.
