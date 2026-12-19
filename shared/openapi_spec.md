# SANCTUARY OS - Canonical REST Contract v1.0.2

This file is normative. Backend, web and mobile must use these exact paths, field names, enums and response shapes. Do not copy endpoints or field names from earlier architecture PDFs.

## 1. Protocol conventions

- Base URL: `http://<LAPTOP_LAN_IP>:8000`.
- JSON request/response bodies; UTF-8.
- IDs are immutable strings (`Z1`, `R1`, `SH1`, UUIDs for generated records).
- Timestamps are UTC ISO-8601 strings.
- Coordinates are fictional SVG map units (0..1000 by 0..640), not latitude/longitude.
- All successful mutation responses include `state_version` and `scenario_generation`.
- Global `state_version` is monotonically increasing and NEVER resets to 1.
- `scenario_generation` increases by 1 on every demo reset. Every mobile-created write carries the generation from the state snapshot used to create it.
- Polling interval is 2,000 ms. Both clients use `GET /api/state?since_version=N`.
- Do not require WebSockets, remote push notifications, external map tiles, a cloud service or a third-party routing service.

### Success envelope

Resource endpoints return:

```json
{
  "state_version": 12,
  "scenario_generation": 1,
  "data": { }
}
```

### State polling response

Unchanged:

```json
{"changed": false, "state_version": 12, "scenario_generation": 1}
```

Changed:

```json
{
  "changed": true,
  "state_version": 13,
  "scenario_generation": 1,
  "data": {
    "simulation": {"simulation_tick": 4, "simulation_running": false, "tick_interval_ms": 5000, "comms_blackout": false},
    "zones": [], "roads": [], "shelters": [], "depots": [],
    "sos_reports": [], "assignments": [], "recent_events": []
  }
}
```

The state snapshot is small (10 zones, 13 roads, 3 shelters) and may be returned in full when changed. The server does not send a partial patch in v1.0.

### Error envelope

```json
{
  "error": {
    "code": "STALE_GENERATION",
    "message": "This offline request belongs to an older scenario generation.",
    "details": {"request_generation": 1, "current_generation": 2}
  },
  "state_version": 24,
  "scenario_generation": 2
}
```

Common codes: `VALIDATION_ERROR` (422), `NOT_FOUND` (404), `STATE_CONFLICT` (409), `IDEMPOTENCY_CONFLICT` (409), `STALE_GENERATION` (409), `NO_FEASIBLE_ROUTE` (409 for explicit preview; assignment remains visible as `no_route`), `INSUFFICIENT_STOCK` (409), `COMMS_BLACKOUT` (503), `MODEL_FALLBACK` (not an error; reported in health/state), `INTERNAL_ERROR` (500).

Coordinator-only writes require `X-Coordinator-Token`. The backend reads the token from `SANCTUARY_COORDINATOR_TOKEN` in `backend/.env`; the local clients read it from `VITE_COORDINATOR_TOKEN` (`web/.env`) and `EXPO_PUBLIC_COORDINATOR_TOKEN` (`mobile/.env`). These values must be identical for the demo. This is demo protection only, not production authentication; do not commit real secrets. Backend listener settings are `SANCTUARY_HOST=0.0.0.0`, `SANCTUARY_PORT=8000`, and `SANCTUARY_DB_PATH=./data/sanctuary.db`. Web uses `VITE_API_BASE_URL=http://<LAPTOP_LAN_IP>:8000`; mobile uses `EXPO_PUBLIC_API_BASE_URL=http://<LAPTOP_LAN_IP>:8000`. A physical phone must use the laptop LAN IP, never `localhost`. These client-prefixed demo token values are bundled into local client builds and are not secrets; never reuse them for production.

### Idempotency

All mobile-originated POST writes include `client_id`, `idempotency_key` and `scenario_generation`. Mobile create operations (`POST /api/sos`, `POST /api/reports/hazard`) intentionally do not require `expected_state_version`: the backend validates against the current authoritative state inside its write transaction, avoiding unnecessary conflicts when another client advances the simulation. Mutations based on a prior coordinator decision (scenario changes, overrides, simulation controls/steps, reset, committed allocations, assignment transitions) do require `expected_state_version`. The backend stores a SHA-256 hash of the canonical HTTP method, normalized path and canonical request body. Repeating the same key and same body returns the original resource (HTTP 200, `idempotent_replay: true`) without repeating side effects. Same key with a different body returns `409 IDEMPOTENCY_CONFLICT`. A request from an old generation returns `409 STALE_GENERATION` and is never inserted.

## 2. Canonical enums

- Zone status: `safe | warning | dangerous`.
- Shelter operational status in database: `open | compromised`. API-derived shelter status: `open | full | compromised`.
- SOS priority: `routine | urgent | immediate`.
- SOS status: `open | assigned | en_route | resolved | unroutable | cancelled`.
- Assignment status: `assigned | en_route | arrived | no_route | cancelled`.
- Supply need: `none | food | energy | medical | all`.
- Hazard review status: `pending | approved | rejected`.
- Simulation action: `start | pause`.

## 2A. Canonical naming and derived fields (normative)

- Global version: `state_version` only. Do not use `version` or `revision`.
- Reset generation: `scenario_generation` only. Do not use `generation` alone.
- Simulation counter: `simulation_tick` only. Do not expose `tick` as an alternate field.
- Simulation status: `simulation_running` only.
- Zone status: `current_status` is derived from raw `hazard_intensity`; `override_status` is nullable coordinator override; `effective_status` is `override_status ?? current_status`. Routing uses `effective_status`. Model A predicts `predicted_next_status` from raw physical features and does not train on coordinator overrides.
- Zone model probabilities: `p_safe`, `p_warning`, `p_dangerous`; `risk_confidence` is the maximum class probability when the model is active, otherwise 0.
- SOS priority: `predicted_priority` is Model B output; `manual_priority` is nullable coordinator override; `effective_priority` is the value used for queue ordering. `triage_confidence` and `triage_score` are different measures and must not be renamed or conflated.
- Shelter database status: `operational_status` (`open` or `compromised`). API-derived `shelter_status` is `compromised`, `full`, or `open`. `reserved_capacity` and `available_capacity` are derived from assignments; they are never independently edited.
- Assignment storage: `route_path_json` and `route_road_ids_json` are JSON text in SQLite; API fields are arrays named `route_path` and `road_ids`.
- Road length: `distance_units` in both database and API.
- Timestamps: UTC ISO-8601 strings.
- Map coordinates: `x` and `y` in the fictional SVG coordinate space; never call them latitude/longitude.

Every state-changing request carries `scenario_generation`, `client_id`, and `idempotency_key`. Coordinator decisions and mutations based on an observed snapshot additionally carry `expected_state_version`. The two mobile create operations (`POST /api/sos` and `POST /api/reports/hazard`) deliberately omit `expected_state_version` and are applied against current server state inside the transaction. Automatic scheduler ticks are server initiated. The backend checks an existing idempotency record before rejecting an old generation, so a retry of a reset whose response was lost can replay its original response safely. A new write with a stale generation is rejected.

## 3. Endpoints

### 3.1 Health and state

`GET /api/health`

Returns backend/database readiness, simulation status and model state.

```json
{"data":{"status":"ok","database":"ok","model_a_status":"active","model_b_status":"active","simulation_running":false},"state_version":1,"scenario_generation":1}
```

`GET /api/state?since_version=12`

Returns the state polling response described above. If `since_version` is omitted, return the current full snapshot. Negative or non-integer values return 422.

`GET /api/metrics`

Returns actual held-out metrics, baseline metrics, dataset seeds and model metadata. Never hardcode illustrative accuracy values.

### 3.2 Simulation

`GET /api/simulation`

Returns `simulation_tick`, `simulation_running`, `tick_interval_ms`, thresholds, last tick timestamp and the most recent simulation-history summary.

`GET /api/simulation/history?limit=100`

Returns the most recent recorded zone history rows, bounded to 500 rows. Each row includes `scenario_generation`, `from_tick`, `to_tick`, `zone_id`, `hazard_before`, `hazard_after`, `predicted_next_status`, `actual_next_status`, `p_safe`, `p_warning`, `p_dangerous`, `model_status` and `created_at`.

`POST /api/simulation/control`

Coordinator-only. Request:

```json
{"action":"start","tick_interval_ms":5000,"expected_state_version":12,"scenario_generation":1,"client_id":"web-console","idempotency_key":"sim-control-001"}
```

`action` is `start` or `pause`. Start/pause updates the server-owned scheduler. Allowed interval is 1,000-60,000 ms. The same simulation service is used by scheduler and manual step. Response includes new running status and state version.

`POST /api/simulation/step`

Coordinator-only, accepted only while simulation is paused. Request:

```json
{"expected_state_version":12,"client_id":"web-demo","idempotency_key":"step-004","scenario_generation":1}
```

Advances exactly one tick, calls the canonical `step_world()` function, records predicted-versus-actual results, recomputes future predictions and performs re-planning in the same transaction. Duplicate idempotency keys do not advance a second tick.

### 3.3 Scenario / crisis controls

`POST /api/scenario/apply`

Coordinator-only. Request:

```json
{
  "expected_state_version":12,
  "scenario_generation":1,
  "client_id":"web-demo",
  "idempotency_key":"chaos-001",
  "event_type":"road_block",
  "payload":{"road_id":"R7","is_blocked":true}
}
```

Supported v1 events:

- `zone_hazard_set`: `{ "zone_id":"Z3", "hazard_intensity":0.9 }`
- `zone_status_override`: `{ "zone_id":"Z3", "override_status":"dangerous", "reason":"Crisis injection" }`
- `road_block`: `{ "road_id":"R7", "is_blocked":true }`
- `shelter_status`: `{ "shelter_id":"SH1", "operational_status":"compromised" }`
- `shelter_capacity`: `{ "shelter_id":"SH3", "capacity":25 }`
- `population_surge`: `{ "zone_id":"Z6", "population_delta":100 }`
- `stock_shock`: `{ "owner_type":"shelter", "owner_id":"SH3", "resource_type":"medical", "quantity_delta":-15 }`
- `comms_blackout`: `{ "enabled":true }`
- `mitigation_set`: `{ "zone_id":"Z5", "mitigation_level":0.8 }`
- `add_hazard_type`: `{ "type_name":"temporal_distortion", "zone_id":"Z5", "extra_hazard_intensity":0.4 }`

Every event is validated before mutation. A scenario event modifies database state/configuration, runs the re-plan cascade and increments `state_version` exactly once. It must not merely recolour the map.

`POST /api/demo/reset`

Coordinator-only. Request:

```json
{"confirm":true,"expected_state_version":13,"scenario_generation":1,"client_id":"web-console","idempotency_key":"demo-reset-001"}
```

Reloads the exact `shared/scenario.json` seed in a foreign-key-safe transaction, recreates the seed SOS through the normal SOS service, clears transient event/simulation history and allocation state, pauses the simulation, turns off communication blackout, increments `scenario_generation` by 1 and increments (never resets) `state_version`. Pending old-generation mobile outbox entries are retained locally but rejected by the server as stale.

### 3.4 Zones and risk overrides

`GET /api/zones`

Returns all zones with raw hazard values, derived `current_status`, nullable `override_status`, derived `effective_status` (`override_status` when set, otherwise `current_status`), `predicted_next_status`, `p_safe`, `p_warning`, `p_dangerous`, `risk_confidence`, model status and population. `current_status` is derived only from `hazard_intensity`; it is never stored as an independently mutable field.

`PATCH /api/zones/{zone_id}/override`

Coordinator-only. Request:

```json
{"override_status":"dangerous","reason":"Confirmed collapse","expected_state_version":13,"scenario_generation":1,"client_id":"web-console","idempotency_key":"zone-override-001"}
```

Set `override_status` to `null` to clear an override. This changes effective status but does not overwrite the underlying hazard value or Model A output. Triggers re-planning.

### 3.5 SOS and triage

`POST /api/sos`

Request:

```json
{
  "client_id":"phone-01",
  "idempotency_key":"phone-01-sos-0001",
  "scenario_generation":1,
  "zone_id":"Z6",
  "group_size":12,
  "injury_level":3,
  "mobility_limit":1,
  "supply_need":"medical",
  "note":"Trapped near the damaged crossing"
}
```

The backend validates, persists the SOS, runs Model B/rule fallback, creates or updates an assignment through the capacity-aware re-planner, and returns both the SOS and assignment. It never rejects an otherwise valid SOS because a model is unavailable. If no route is feasible, SOS remains visible with status `unroutable` and an explanation.

`GET /api/sos?status=open`

Returns the queue ordered by effective priority (immediate, urgent, routine), then creation time ascending, then ID ascending. `status` may be omitted or be any SOS status.

`PATCH /api/sos/{sos_id}/override`

Coordinator-only. Request:

```json
{"manual_priority":"immediate","reason":"Coordinator verified critical injury","expected_state_version":14,"scenario_generation":1,"client_id":"web-console","idempotency_key":"triage-override-001"}
```

Use `manual_priority:null` to clear override. Model output is preserved separately. Escalation may ratchet priority up after a new hazard; automatic re-planning must not downgrade an already active priority. A coordinator can explicitly change or clear the override.

### 3.6 Routing and assignments

`POST /api/routes/plan`

Preview only; does not reserve shelter capacity or create an assignment. Request:

```json
{"zone_id":"Z6","group_size":12,"preferred_shelter_id":null}
```

Response `data` includes `feasible`, `shelter_id`, `route_path`, `road_ids`, `total_cost`, `available_capacity` and `explanation`. `state_version` appears only in the outer success envelope. If none is feasible, return HTTP 409 with `NO_FEASIBLE_ROUTE`.

`GET /api/assignments`

Returns assignments and their route versions/statuses.

`PATCH /api/assignments/{assignment_id}`

Mobile/responder or coordinator update. Request:

```json
{
  "client_id":"responder-device-01",
  "idempotency_key":"arrival-0001",
  "scenario_generation":1,
  "status":"arrived",
  "expected_state_version":16
}
```

Allowed transitions: `assigned -> en_route | cancelled`; `en_route -> arrived | cancelled`. Repeated arrival is idempotent and must not increment shelter occupancy twice. On first arrival, increase shelter occupancy by the assignment group size and release its capacity reservation in the same transaction. Existing occupancy is never silently reduced if a shelter capacity is lowered below current occupancy.

### 3.7 Hazard reports

`POST /api/reports/hazard`

Mobile-originated, idempotent. Request:

```json
{
  "client_id":"responder-device-01",
  "idempotency_key":"hazard-0001",
  "scenario_generation":1,
  "zone_id":"Z4",
  "road_id":"R7",
  "hazard_type":"collapse",
  "severity":5,
  "note":"Road surface collapsed"
}
```

The report is stored as `pending` by default and appears immediately in the web incident feed. A report does not automatically close a road solely because one user submitted it.

`PATCH /api/reports/hazard/{report_id}`

Coordinator-only. Request `{ "review_status":"approved", "expected_state_version":17, "scenario_generation":1, "client_id":"web-console", "idempotency_key":"hazard-review-001" }` or `rejected`. Approval applies a deterministic zone effect: `extra_hazard_intensity = max(existing_extra_hazard_intensity, severity / 5.0)` for the reported zone, logs the approval, and runs re-planning. A hazard report alone does not block its `road_id`; a coordinator must explicitly use the `road_block` Chaos Panel event to close a road.

### 3.8 Shelters and resources

`GET /api/shelters`

Returns capacity, occupancy, derived reserved capacity, available capacity, `over_capacity_commitment`, derived status, stock levels and shortage indicators. `reserved_capacity` is calculated from assignments whose status is `assigned` or `en_route`; it is not independently editable. `over_capacity_commitment` is true when occupancy plus reservations exceeds capacity after a crisis capacity reduction.

`GET /api/depots`

Returns each depot and its `food_stock`, `energy_stock`, and `medical_stock`.

`PATCH /api/shelters/{shelter_id}/occupancy`

Responder/coordinator correction. Request: `{ "client_id":"responder-device-01", "idempotency_key":"occupancy-001", "scenario_generation":1, "expected_state_version":18, "occupancy_delta":5, "reason":"Manual headcount correction" }`. Apply the integer delta atomically; the resulting occupancy cannot be negative. A positive correction may reveal an over-capacity shelter; preserve the real headcount, flag over-capacity commitments, and block new admissions rather than silently reducing occupancy. This endpoint does not alter assignment arrivals.

`POST /api/resources/allocate`

Coordinator-only. Preview request (read-only):

```json
{"commit":false}
```

The preview response returns the `state_version` and `scenario_generation` it used. A subsequent commit must send those observed values plus `client_id` and `idempotency_key` so the backend can reject a stale plan.

`commit:false` previews an integer allocation from the central depot and is read-only. Per-shelter target stock is `max(minimum_target_stock, (occupancy + reserved_capacity) * target_stock_per_occupant)`; active assigned/en-route groups are included because they will consume supplies on arrival; `commit:true` requires `expected_state_version`, `scenario_generation`, `client_id` and `idempotency_key`, then revalidates the expected state version and atomically transfers stock from the depot to shelters, records `resource_events`, stores an allocation run and increments the state version. Response includes per-shelter amounts, before/after stock, total unmet need, fulfillment and Jain's index for food, energy and medical resources.

## 4. Client polling and blackout behaviour

Both clients poll `GET /api/state?since_version=N` every 2 seconds when online. After a successful mutation, the client triggers an immediate refresh. On a failed request, the UI retains the last known snapshot and shows a clear stale/backend-unreachable banner.

When scenario `comms_blackout=true`, the API returns `503 COMMS_BLACKOUT` only for requests marked `X-Client-Type: mobile`; web/coordinator access remains available for the simulation demo. The mobile app queues writes locally and shows its cached route with a `STALE / CACHED` badge and last-update time. This is an explicit simulated blackout, not a claim that the phone's real radio network was disabled.

Expo Go on Android must not depend on remote push notifications. Use in-app banners and local state refresh.


## 5. Transaction, version and assignment invariants (normative)

1. SQLite is the single source of truth. Use WAL mode, foreign keys ON, `busy_timeout=5000`, one write transaction at a time, and `BEGIN IMMEDIATE` for every state-changing operation. Run the server with one Uvicorn worker because the local server-owned simulation scheduler is single-process.
2. Every successful state-changing transaction increments `state_version` exactly once, after all derived work succeeds. A read, preview, rejected request, validation failure, or idempotent replay does not increment it. A failed transaction rolls back completely.
3. Compare `expected_state_version` inside the write transaction. On mismatch return `409 STATE_CONFLICT` with current `state_version` and `scenario_generation`; clients refresh and decide whether to retry.
4. For writes with an idempotency key, canonicalise and hash the request JSON. Same `(client_id, idempotency_key)` and same body replays the stored status/body without side effects; same key and different body returns `409 IDEMPOTENCY_CONFLICT`. Look up an existing key before stale-generation validation to support lost-response retries across reset.
5. On reset, restore all scenario tables from `shared/scenario.json`, increment `scenario_generation` and `state_version`, reset `simulation_tick` to 0, pause simulation and clear transient event/history/allocation rows. Never reset `state_version`.
6. Derived `reserved_capacity` is the sum of `group_size` for assignments with status `assigned` or `en_route`. `available_capacity = max(0, capacity - occupancy - reserved_capacity)`. If a crisis reduces capacity below existing occupancy plus commitments, do not erase real occupancy or silently cancel en-route groups; flag over-capacity commitments and block new admissions.
7. Assignment transitions are `assigned -> en_route -> arrived`, with `cancelled` allowed from `assigned` or `en_route`; `no_route` may return to `assigned` on a later successful re-plan. First transition to `arrived` increments occupancy and releases reservation atomically. Repeating it is idempotent.
8. Re-plan order: preserve still-feasible en-route assignments first; reroute en-route assignments only when their remaining route or destination becomes invalid; then process other active SOS by effective priority descending, created_at ascending, ID ascending. Assigned (not en-route) routes are sticky unless invalid or a new route cost is strictly less than 0.75 times current cost. A coordinator-pinned assignment stays pinned while feasible.
9. `effective_priority` may be escalated automatically when hazard worsens, but is never automatically reduced. Only an explicit coordinator override can lower it.
10. A valid SOS is always stored even when no route exists or a model is in fallback. It remains visible with SOS status `unroutable` and an assignment status `no_route`; re-planning retries it.
11. Hazard reports are created with `review_status=pending`. A report alone does not block a road or mutate hazard intensity. Coordinator approval applies the configured effect and triggers re-planning; rejection only updates review state.
12. `POST /api/routes/plan` is a preview only: it never reserves capacity or creates an assignment. Assignment creation happens only inside the SOS/re-planning transaction.
13. Resource allocation first returns a preview. `commit=true` rechecks `expected_state_version`, transfers integer stock from depot to shelters atomically, writes `resource_events` and `allocation_runs`, and increments `state_version` once. No stock may become negative.
14. During `comms_blackout`, only mobile-client requests marked `X-Client-Type: mobile` receive `503 COMMS_BLACKOUT`. The web command centre remains available. The phone queues writes and clearly marks the last route snapshot as stale; it must never present a cached route as currently verified safe.
15. All errors use the one error envelope defined in section 1. Do not invent endpoint-specific error shapes.


## 6. Canonical response fields (normative)

### SOS create response

`POST /api/sos` returns HTTP 201 for a new request or HTTP 200 for an idempotent replay:

```json
{
  "state_version": 21,
  "scenario_generation": 1,
  "data": {
    "sos": {
      "id": "SOS-0003", "client_id": "phone-01", "idempotency_key": "phone-01-sos-0001",
      "scenario_generation": 1, "zone_id": "Z6", "group_size": 12, "injury_level": 3,
      "mobility_limit": 1, "supply_need": "medical", "note": "Trapped near the damaged crossing",
      "predicted_priority": "immediate", "triage_score": 0.82, "triage_confidence": 0.86,
      "needs_manual_review": false, "manual_priority": null, "effective_priority": "immediate",
      "status": "assigned"
    },
    "assignment": {
      "id": "ASG-0003", "sos_id": "SOS-0003", "shelter_id": "SH1", "group_size": 12,
      "route_path": ["Z6", "Z3", "Z1"], "road_ids": ["R8", "R2"],
      "total_cost": 34.2, "status": "assigned", "route_version": 1,
      "reroute_reason": "Initial assignment"
    },
    "idempotent_replay": false
  }
}
```

The example values are illustrative, not expected model outputs. `route_path` and `road_ids` are JSON arrays in the API; SQLite stores them in `route_path_json` and `route_road_ids_json`.

### Hazard report create response

`POST /api/reports/hazard` returns a pending report. It does not apply a hazard effect until a coordinator approves it.

```json
{
  "state_version": 22, "scenario_generation": 1,
  "data": {
    "report": {"id":"HR-0002", "client_id":"responder-01", "idempotency_key":"hazard-0001",
      "zone_id":"Z4", "road_id":"R7", "hazard_type":"collapse", "severity":5,
      "review_status":"pending"}
  }
}
```

### Assignment update response

`PATCH /api/assignments/{assignment_id}` returns the updated assignment plus the derived shelter capacity summary. First transition to `arrived` increments `shelters.occupancy` exactly once and releases the assignment reservation in the same transaction.

### Shelter response fields

`GET /api/shelters` returns each shelter with: `id`, `name`, `zone_id`, `capacity`, `occupancy`, `reserved_capacity`, `available_capacity`, `operational_status`, derived `shelter_status`, `food_stock`, `energy_stock`, `medical_stock`, and `shortage` details. `reserved_capacity` comes from the SQL view `shelter_capacity_summary`.

### Resource allocation response fields

`POST /api/resources/allocate` returns `committed`, `allocations` (integer quantities by shelter and resource), `before_stock`, `after_stock`, `total_need`, `total_allocated`, `unmet_need`, `fulfilment_ratio`, and `jain_fairness` (one value per resource). Preview requests do not mutate state or increment `state_version`; committed requests do.

## 7. Endpoint mutation and error matrix (normative)

| Endpoint | Role | Concurrency / idempotency | State change |
|---|---|---|---|
| `POST /api/simulation/control` | Coordinator | expected version + generation + idempotency | Yes |
| `POST /api/simulation/step` | Coordinator | expected version + generation + idempotency | Yes, one tick |
| `POST /api/scenario/apply` | Coordinator | expected version + generation + idempotency | Yes |
| `POST /api/demo/reset` | Coordinator | expected version + generation + idempotency; replay lookup before stale-generation rejection | Yes |
| `PATCH /api/zones/{id}/override` | Coordinator | expected version + generation + idempotency | Yes |
| `POST /api/sos` | Civilian/mobile or seed | generation + idempotency; no expected version | Yes |
| `PATCH /api/sos/{id}/override` | Coordinator | expected version + generation + idempotency | Yes |
| `POST /api/routes/plan` | Any connected client | Preview only; no idempotency required | No |
| `PATCH /api/assignments/{id}` | Responder/coordinator | expected version + generation + idempotency | Yes |
| `PATCH /api/shelters/{id}/occupancy` | Responder/coordinator | expected version + generation + idempotency | Yes |
| `GET /api/depots` | Any connected client | Read only | No |
| `GET /api/simulation/history` | Any connected client | Read only | No |
| `POST /api/reports/hazard` | Responder/mobile | generation + idempotency; no expected version | Yes (pending report only) |
| `PATCH /api/reports/hazard/{id}` | Coordinator | expected version + generation + idempotency | Yes |
| `POST /api/resources/allocate` | Coordinator | preview: read-only; commit: expected version + generation + idempotency | Only when committed |

All state-changing endpoints use one success envelope and one error envelope. A no-route result is a valid persisted operational state for an SOS; it is not a reason to drop the SOS.
