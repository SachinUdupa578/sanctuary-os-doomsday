# SANCTUARY OS - Canonical Contract Bundle v1.0.2

This bundle is the single source of truth for both Antigravity accounts.

## Files
- `shared/schema.sql`: complete SQLite DDL, constraints, indexes and derived shelter-capacity view.
- `shared/scenario.json`: exact seeded world and simulation/routing/resource parameters.
- `shared/openapi_spec.md`: canonical REST contract, names, payloads, errors, versioning and transaction invariants.
- `shared/theme_tokens.json`: shared poster-aligned UI design tokens.
- `docs/ML_AND_SIMULATION.md`: deterministic simulator, exact model features, training labels, routing and allocation algorithms.
- `tests/validate_contract.py`: structural validation for schema and seed data.

## Canonical world
10 zones, 13 roads, 3 shelters, 1 central depot. `R13` is initially blocked, deliberately leaving `Z10` unreachable as a negative route test. `SH2` is initially full. These are intentional fixtures, not seed defects. Zone `Z9` has been moved inside the 1000 x 640 SVG map bounds.

## Two-account ownership
- Account 1: backend, database, simulation, ML, routing, allocation, tests.
- Account 2: web app AND mobile app, shared UI tokens, client-side sync, offline outbox.
- Humans own and freeze `shared/`; neither account may rename or modify the contract unilaterally.

## Freeze rules
No duplicate naming aliases. Do not introduce `revision`, `version`, `tick`, `running`, `predicted_risk`, `current_status` as a stored field, `reserved`, or alternate route field names. Canonical state names are `state_version`, `scenario_generation`, `simulation_tick`, `simulation_running`, `current_status` (derived), `override_status`, `effective_status` (derived), `predicted_next_status`, `predicted_priority`, `manual_priority`, `effective_priority`, `reserved_capacity` (derived), `route_path` (API), and `route_path_json` (SQLite).
