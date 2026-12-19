PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS scenario_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    scenario_id TEXT NOT NULL,
    scenario_generation INTEGER NOT NULL DEFAULT 1 CHECK (scenario_generation >= 1),
    state_version INTEGER NOT NULL DEFAULT 1 CHECK (state_version >= 1),
    simulation_tick INTEGER NOT NULL DEFAULT 0 CHECK (simulation_tick >= 0),
    simulation_running INTEGER NOT NULL DEFAULT 0 CHECK (simulation_running IN (0,1)),
    tick_interval_ms INTEGER NOT NULL DEFAULT 5000 CHECK (tick_interval_ms BETWEEN 1000 AND 60000),
    comms_blackout INTEGER NOT NULL DEFAULT 0 CHECK (comms_blackout IN (0,1)),
    model_a_status TEXT NOT NULL DEFAULT 'fallback' CHECK (model_a_status IN ('active','fallback')),
    model_b_status TEXT NOT NULL DEFAULT 'fallback' CHECK (model_b_status IN ('active','fallback')),
    scenario_config_json TEXT NOT NULL DEFAULT '{}',
    last_tick_at TEXT,
    last_reset_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    population INTEGER NOT NULL DEFAULT 0 CHECK (population >= 0),
    population_density REAL NOT NULL DEFAULT 0 CHECK (population_density BETWEEN 0 AND 1),
    hazard_intensity REAL NOT NULL DEFAULT 0 CHECK (hazard_intensity BETWEEN 0 AND 1),
    source_intensity REAL NOT NULL DEFAULT 0 CHECK (source_intensity BETWEEN 0 AND 1),
    neighbour_hazard_avg REAL NOT NULL DEFAULT 0 CHECK (neighbour_hazard_avg BETWEEN 0 AND 1),
    hazard_trend REAL NOT NULL DEFAULT 0 CHECK (hazard_trend BETWEEN -1 AND 1),
    structural_stability REAL NOT NULL DEFAULT 1 CHECK (structural_stability BETWEEN 0 AND 1),
    disruption_level REAL NOT NULL DEFAULT 0 CHECK (disruption_level BETWEEN 0 AND 1),
    mitigation_level REAL NOT NULL DEFAULT 0 CHECK (mitigation_level BETWEEN 0 AND 1),
    extra_hazard_intensity REAL NOT NULL DEFAULT 0 CHECK (extra_hazard_intensity BETWEEN 0 AND 1),
    override_status TEXT CHECK (override_status IN ('safe','warning','dangerous') OR override_status IS NULL),
    predicted_next_status TEXT NOT NULL DEFAULT 'safe' CHECK (predicted_next_status IN ('safe','warning','dangerous')),
    p_safe REAL NOT NULL DEFAULT 1 CHECK (p_safe BETWEEN 0 AND 1),
    p_warning REAL NOT NULL DEFAULT 0 CHECK (p_warning BETWEEN 0 AND 1),
    p_dangerous REAL NOT NULL DEFAULT 0 CHECK (p_dangerous BETWEEN 0 AND 1),
    risk_confidence REAL NOT NULL DEFAULT 0 CHECK (risk_confidence BETWEEN 0 AND 1),
    updated_at TEXT NOT NULL,
    CHECK (ABS((p_safe + p_warning + p_dangerous) - 1.0) < 0.001)
);

CREATE TABLE IF NOT EXISTS roads (
    id TEXT PRIMARY KEY,
    from_zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    to_zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    distance_units REAL NOT NULL CHECK (distance_units > 0),
    is_blocked INTEGER NOT NULL DEFAULT 0 CHECK (is_blocked IN (0,1)),
    updated_at TEXT NOT NULL,
    CHECK (from_zone_id <> to_zone_id)
);

CREATE TABLE IF NOT EXISTS shelters (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    zone_id TEXT NOT NULL REFERENCES zones(id),
    capacity INTEGER NOT NULL CHECK (capacity >= 0),
    occupancy INTEGER NOT NULL DEFAULT 0 CHECK (occupancy >= 0),
    operational_status TEXT NOT NULL DEFAULT 'open' CHECK (operational_status IN ('open','compromised')),
    food_stock INTEGER NOT NULL DEFAULT 0 CHECK (food_stock >= 0),
    energy_stock INTEGER NOT NULL DEFAULT 0 CHECK (energy_stock >= 0),
    medical_stock INTEGER NOT NULL DEFAULT 0 CHECK (medical_stock >= 0),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS depots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    food_stock INTEGER NOT NULL DEFAULT 0 CHECK (food_stock >= 0),
    energy_stock INTEGER NOT NULL DEFAULT 0 CHECK (energy_stock >= 0),
    medical_stock INTEGER NOT NULL DEFAULT 0 CHECK (medical_stock >= 0),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sos_reports (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    scenario_generation INTEGER NOT NULL,
    zone_id TEXT NOT NULL REFERENCES zones(id),
    group_size INTEGER NOT NULL CHECK (group_size BETWEEN 1 AND 500),
    injury_level INTEGER NOT NULL CHECK (injury_level BETWEEN 0 AND 3),
    mobility_limit INTEGER NOT NULL DEFAULT 0 CHECK (mobility_limit IN (0,1)),
    supply_need TEXT NOT NULL DEFAULT 'none' CHECK (supply_need IN ('none','food','energy','medical','all')),
    note TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'mobile' CHECK (source IN ('mobile','web','seed')),
    predicted_priority TEXT NOT NULL CHECK (predicted_priority IN ('routine','urgent','immediate')),
    triage_score REAL NOT NULL DEFAULT 0 CHECK (triage_score BETWEEN 0 AND 1),
    triage_confidence REAL NOT NULL DEFAULT 0 CHECK (triage_confidence BETWEEN 0 AND 1),
    needs_manual_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_manual_review IN (0,1)),
    manual_priority TEXT CHECK (manual_priority IN ('routine','urgent','immediate') OR manual_priority IS NULL),
    manual_priority_reason TEXT,
    effective_priority TEXT NOT NULL CHECK (effective_priority IN ('routine','urgent','immediate')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','en_route','resolved','unroutable','cancelled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (client_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS assignments (
    id TEXT PRIMARY KEY,
    sos_id TEXT NOT NULL UNIQUE REFERENCES sos_reports(id) ON DELETE CASCADE,
    shelter_id TEXT REFERENCES shelters(id),
    group_size INTEGER NOT NULL CHECK (group_size BETWEEN 1 AND 500),
    route_path_json TEXT NOT NULL DEFAULT '[]',
    route_road_ids_json TEXT NOT NULL DEFAULT '[]',
    total_cost REAL,
    status TEXT NOT NULL CHECK (status IN ('assigned','en_route','arrived','no_route','cancelled')),
    route_version INTEGER NOT NULL DEFAULT 1 CHECK (route_version >= 1),
    previous_shelter_id TEXT REFERENCES shelters(id),
    reroute_reason TEXT,
    pinned_by_coordinator INTEGER NOT NULL DEFAULT 0 CHECK (pinned_by_coordinator IN (0,1)),
    responder_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hazard_reports (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    scenario_generation INTEGER NOT NULL,
    zone_id TEXT NOT NULL REFERENCES zones(id),
    road_id TEXT REFERENCES roads(id),
    hazard_type TEXT NOT NULL,
    severity INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 5),
    note TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'mobile' CHECK (source IN ('mobile','web','seed')),
    review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected')),
    created_at TEXT NOT NULL,
    reviewed_at TEXT,
    reviewed_by TEXT,
    UNIQUE (client_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS simulation_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scenario_generation INTEGER NOT NULL,
    from_tick INTEGER NOT NULL,
    to_tick INTEGER NOT NULL,
    zone_id TEXT NOT NULL REFERENCES zones(id),
    hazard_before REAL NOT NULL,
    hazard_after REAL NOT NULL,
    predicted_next_status TEXT NOT NULL,
    actual_next_status TEXT NOT NULL,
    p_safe REAL NOT NULL,
    p_warning REAL NOT NULL,
    p_dangerous REAL NOT NULL,
    model_status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (scenario_generation, to_tick, zone_id)
);

CREATE TABLE IF NOT EXISTS resource_events (
    id TEXT PRIMARY KEY,
    scenario_generation INTEGER NOT NULL,
    owner_type TEXT NOT NULL CHECK (owner_type IN ('shelter','depot')),
    owner_id TEXT NOT NULL,
    resource_type TEXT NOT NULL CHECK (resource_type IN ('food','energy','medical')),
    quantity_delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS allocation_runs (
    id TEXT PRIMARY KEY,
    scenario_generation INTEGER NOT NULL,
    state_version INTEGER NOT NULL,
    committed INTEGER NOT NULL CHECK (committed IN (0,1)),
    allocations_json TEXT NOT NULL,
    fairness_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_log (
    id TEXT PRIMARY KEY,
    scenario_generation INTEGER NOT NULL,
    simulation_tick INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('info','warning','critical')),
    message TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    scenario_generation INTEGER NOT NULL,
    request_hash TEXT NOT NULL,
    response_status INTEGER NOT NULL,
    response_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (client_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_roads_from ON roads(from_zone_id);
CREATE INDEX IF NOT EXISTS idx_roads_to ON roads(to_zone_id);
CREATE INDEX IF NOT EXISTS idx_sos_status_priority ON sos_reports(status, effective_priority, created_at);
CREATE INDEX IF NOT EXISTS idx_assignments_shelter_status ON assignments(shelter_id, status);
CREATE INDEX IF NOT EXISTS idx_hazard_reports_zone_review ON hazard_reports(zone_id, review_status);
CREATE INDEX IF NOT EXISTS idx_sim_history_generation_tick ON simulation_history(scenario_generation, to_tick);
CREATE INDEX IF NOT EXISTS idx_event_log_generation_tick ON event_log(scenario_generation, simulation_tick);


-- Derived capacity read model. Reservations are never edited independently.
CREATE VIEW IF NOT EXISTS shelter_capacity_summary AS
SELECT
    s.id AS shelter_id,
    s.capacity,
    s.occupancy,
    COALESCE(SUM(CASE WHEN a.status IN ('assigned','en_route') THEN a.group_size ELSE 0 END), 0) AS reserved_capacity,
    MAX(0, s.capacity - s.occupancy - COALESCE(SUM(CASE WHEN a.status IN ('assigned','en_route') THEN a.group_size ELSE 0 END), 0)) AS available_capacity,
    CASE WHEN s.occupancy + COALESCE(SUM(CASE WHEN a.status IN ('assigned','en_route') THEN a.group_size ELSE 0 END), 0) > s.capacity THEN 1 ELSE 0 END AS over_capacity_commitment,
    CASE
        WHEN s.operational_status = 'compromised' THEN 'compromised'
        WHEN s.capacity - s.occupancy - COALESCE(SUM(CASE WHEN a.status IN ('assigned','en_route') THEN a.group_size ELSE 0 END), 0) <= 0 THEN 'full'
        ELSE 'open'
    END AS derived_status
FROM shelters s
LEFT JOIN assignments a ON a.shelter_id = s.id
GROUP BY s.id, s.capacity, s.occupancy, s.operational_status;
