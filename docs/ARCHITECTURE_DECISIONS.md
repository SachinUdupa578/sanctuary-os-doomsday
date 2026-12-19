# SANCTUARY OS - Architecture Decision Record v1.0.2

This file resolves the conflicts among the three submitted architecture proposals. It is normative alongside the contract files.

| Topic | Conflicting proposals | Final decision | Reason |
|---|---|---|---|
| World size | 10 zones / 13 roads in seed assets; 10 zones / 15 roads in one PDF cover note | 10 zones, 13 roads | The canonical `scenario.json`, SQL seed expectations and API state-size note align on 13. The seed is the single source of truth. |
| Map coordinates | Some documents used 1000x640; one zone was outside its bounds | 1000x640 SVG top-left origin; corrected Z9 y from 660 to 600 | One coordinate system; all zones must be visible. |
| State counter | `version`, `revision`, `state_version` | `state_version` | One globally monotonic name; never reset. |
| Reset identity | `generation`, `scenario_generation` | `scenario_generation` | Explicitly scopes offline writes and scenario resets. |
| Simulation counter | `tick`, `simulation_tick` | `simulation_tick` | Same name in DB and API. |
| Simulation status | `running`, `simulation_running` | `simulation_running` | Same name in DB and API. |
| Zone status | `current_status`, `computed_status`, `effective_status` | `current_status` derived from hazard; `override_status` nullable; `effective_status` derived for routing | Separates observation, human override and routing decision. None is a duplicate stored alias. |
| Model A output | `predicted_risk`, `predicted_next_status`, risk classes | `predicted_next_status` plus `p_safe`, `p_warning`, `p_dangerous`, `risk_confidence` | Clear next-step semantics and probability vector. |
| SOS priority | `predicted_priority`, `triage_priority`, `manual_priority`, `effective_priority` | `predicted_priority`, `triage_score`, `triage_confidence`, nullable `manual_priority`, `effective_priority` | Keeps model suggestion, score, confidence, coordinator override and operational priority distinct. |
| Capacity reservation | Stored `reserved` counter vs derived reservations | Derived from assignments with status `assigned` or `en_route`; exposed as `reserved_capacity` | Avoids double-booked or stale counters. SQL view is canonical. |
| Road length | `base_distance`, `distance_km`, `distance_units` | `distance_units` | Fictional SVG units, not kilometres. |
| Route path | `route_path`, `route_path_json`, `route_json` | DB: `route_path_json`; API: `route_path` array | Serialization difference only; no alternate business concept. |
| Communication | WebSockets/push vs polling | REST + 2-second polling | Reliable in local demo and supported by Expo Go. |
| Mobile alerts | Remote push vs in-app | In-app reroute banners and offline outbox | No dependency on remote push infrastructure. |
| Simulator | Static event changes vs live tick | Deterministic discrete-time simulator; one shared `step_world()` | Same physics for runtime, training labels and replay. |
| Resource reserve | Allocation formulas with no stock source | One central depot `D1`, integer stock transfers and resource event log | Makes allocations auditable and prevents stock creation. |
| Shelter full status | Stored `full` enum vs operational open/compromised | DB stores `operational_status`; API derives `shelter_status` | Fullness depends on occupancy and reservations and must be computed. |
| Offline retry after reset | Reject old generation vs replay lost reset response | Idempotency lookup before stale-generation validation | Safe replay without resurrecting old queued requests. |

## Canonical world fixtures

- `Z10` is intentionally unreachable because its only road `R13` starts blocked. This is a negative route test, not an accidental disconnected zone.
- `SH2` starts full to test capacity handling.
- `R6` also starts blocked to create a route constraint.
- `Z9` is inside map bounds at `(660, 600)`.
- The other zones `Z1`-`Z9` form the connected core graph.

## Non-goals

This is a fictional simulation prototype, not an emergency services deployment. It does not provide real-world safety guidance, medical triage, physical road routing, live satellite/GIS data, radio mesh communication or production-grade authentication.

| Idempotency scope | Per-table global key vs per-client ledger | Unique `(client_id, idempotency_key)` in the ledger and both source tables | Keys are namespaced to a client; cross-endpoint conflicts are checked by the shared ledger. |
| Over-capacity handling | Capacity may drop below occupied + assigned people | Preserve real occupants and en-route commitments; expose `over_capacity_commitment` in derived view | Never erase physical occupancy; block new admissions and alert coordinator. |
| Resource target | Stock target based on current occupancy only vs inbound assigned groups | Include occupancy plus active reserved group sizes | Account for supplies needed by groups already assigned/en-route. |

| Re-plan capacity ledger | Seed from all reservations vs rebuild in order | Seed free capacity from capacity - occupancy; reserve valid en-route first; re-evaluate assigned requests once in priority order | Prevents double-counting assigned reservations and preserves people already moving. |
| Idempotency hash | Body-only hash vs endpoint-aware replay | Hash canonical method + normalized path + body | Prevents same client key/body on a different endpoint from replaying the wrong response. |
| Approved hazard report | Implicit road closure vs zone effect | Set `extra_hazard_intensity = max(existing, severity/5)`; road closure requires explicit road_block event | A field report does not silently close a road; approval has a deterministic documented effect. |

| Coordinator token configuration | Unnamed `.env` token in source proposals | Backend `SANCTUARY_COORDINATOR_TOKEN`; web `VITE_COORDINATOR_TOKEN`; mobile `EXPO_PUBLIC_COORDINATOR_TOKEN` | Exact local-demo names; values must match, do not commit secrets. |

| Runtime configuration | Host/port/API URL/token names varied by client | `SANCTUARY_HOST`, `SANCTUARY_PORT`, `SANCTUARY_DB_PATH`, `SANCTUARY_COORDINATOR_TOKEN`, `VITE_API_BASE_URL`, `VITE_COORDINATOR_TOKEN`, `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_COORDINATOR_TOKEN` | One explicit local-demo configuration; phone uses laptop LAN IP rather than localhost. |
