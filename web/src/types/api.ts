// Canonical SANCTUARY OS API Types (v1.0.2)
// Strictly adheres to shared/openapi_spec.md — zero forbidden aliases.

export type ZoneStatus = 'safe' | 'warning' | 'dangerous';
export type ShelterOperationalStatus = 'open' | 'compromised';
export type ShelterDerivedStatus = 'open' | 'full' | 'compromised';
export type SosPriority = 'routine' | 'urgent' | 'immediate';
export type SosStatus = 'open' | 'assigned' | 'en_route' | 'resolved' | 'unroutable' | 'cancelled';
export type AssignmentStatus = 'assigned' | 'en_route' | 'arrived' | 'no_route' | 'cancelled';
export type SupplyNeed = 'none' | 'food' | 'energy' | 'medical' | 'all';
export type HazardReviewStatus = 'pending' | 'approved' | 'rejected';
export type ModelStatus = 'active' | 'fallback';

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
  state_version: number;
  scenario_generation: number;
}

export interface ApiSuccessEnvelope<T> {
  state_version: number;
  scenario_generation: number;
  data: T;
}

export interface SimulationState {
  simulation_tick: number;
  simulation_running: boolean;
  tick_interval_ms: number;
  comms_blackout: boolean;
  model_a_status?: ModelStatus;
  model_b_status?: ModelStatus;
  last_tick_at?: string | null;
}

export interface Zone {
  id: string;
  name: string;
  x: number;
  y: number;
  population: number;
  population_density: number;
  hazard_intensity: number;
  source_intensity: number;
  neighbour_hazard_avg: number;
  hazard_trend: number;
  structural_stability: number;
  disruption_level: number;
  mitigation_level: number;
  extra_hazard_intensity: number;
  current_status: ZoneStatus;
  override_status: ZoneStatus | null;
  effective_status: ZoneStatus;
  predicted_next_status: ZoneStatus;
  p_safe: number;
  p_warning: number;
  p_dangerous: number;
  risk_confidence: number;
  model_status?: ModelStatus;
  updated_at?: string;
}

export interface Road {
  id: string;
  from_zone_id: string;
  to_zone_id: string;
  distance_units: number;
  is_blocked: boolean;
  updated_at?: string;
}

export interface ShelterShortage {
  food?: boolean;
  energy?: boolean;
  medical?: boolean;
  food_deficit?: number;
  energy_deficit?: number;
  medical_deficit?: number;
}

export interface Shelter {
  id: string;
  name: string;
  zone_id: string;
  capacity: number;
  occupancy: number;
  reserved_capacity: number;
  available_capacity: number;
  over_capacity_commitment: boolean;
  operational_status: ShelterOperationalStatus;
  shelter_status: ShelterDerivedStatus;
  food_stock: number;
  energy_stock: number;
  medical_stock: number;
  shortage?: ShelterShortage;
  updated_at?: string;
}

export interface Depot {
  id: string;
  name: string;
  food_stock: number;
  energy_stock: number;
  medical_stock: number;
  updated_at?: string;
}

export interface SosReport {
  id: string;
  client_id: string;
  idempotency_key: string;
  scenario_generation: number;
  zone_id: string;
  group_size: number;
  injury_level: number;
  mobility_limit: number;
  supply_need: SupplyNeed;
  note: string;
  source?: string;
  predicted_priority: SosPriority;
  triage_score: number;
  triage_confidence: number;
  needs_manual_review: boolean;
  manual_priority: SosPriority | null;
  manual_priority_reason?: string | null;
  effective_priority: SosPriority;
  status: SosStatus;
  created_at?: string;
  updated_at?: string;
}

export interface Assignment {
  id: string;
  sos_id: string;
  shelter_id: string | null;
  group_size: number;
  route_path: string[];
  road_ids: string[];
  total_cost: number | null;
  status: AssignmentStatus;
  route_version: number;
  previous_shelter_id?: string | null;
  reroute_reason?: string | null;
  pinned_by_coordinator?: boolean;
  responder_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface HazardReport {
  id: string;
  client_id: string;
  idempotency_key: string;
  scenario_generation: number;
  zone_id: string;
  road_id: string | null;
  hazard_type: string;
  severity: number;
  note: string;
  source?: string;
  review_status: HazardReviewStatus;
  created_at?: string;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
}

export interface EventLogEntry {
  id: string;
  scenario_generation: number;
  simulation_tick: number;
  event_type: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  payload?: Record<string, unknown>;
  created_at: string;
}

export interface StateSnapshotData {
  simulation: SimulationState;
  zones: Zone[];
  roads: Road[];
  shelters: Shelter[];
  depots: Depot[];
  sos_reports: SosReport[];
  assignments: Assignment[];
  hazard_reports?: HazardReport[];
  recent_events: EventLogEntry[];
}

export interface StatePollResponse {
  changed: boolean;
  state_version: number;
  scenario_generation: number;
  data?: StateSnapshotData;
}

export interface HealthData {
  status: string;
  database: string;
  model_a_status: ModelStatus;
  model_b_status: ModelStatus;
  simulation_running: boolean;
}

export interface SimulationHistoryRow {
  scenario_generation: number;
  from_tick: number;
  to_tick: number;
  zone_id: string;
  hazard_before: number;
  hazard_after: number;
  predicted_next_status: ZoneStatus;
  actual_next_status: ZoneStatus;
  p_safe: number;
  p_warning: number;
  p_dangerous: number;
  model_status: ModelStatus;
  created_at: string;
}

export interface RoutePlanResponseData {
  feasible: boolean;
  shelter_id: string | null;
  route_path: string[];
  road_ids: string[];
  total_cost: number | null;
  available_capacity?: number;
  explanation?: string;
}

export interface ResourceAllocationData {
  committed: boolean;
  allocations: Record<string, { food: number; energy: number; medical: number }>;
  before_stock: Record<string, { food: number; energy: number; medical: number }>;
  after_stock: Record<string, { food: number; energy: number; medical: number }>;
  total_need: { food: number; energy: number; medical: number };
  total_allocated: { food: number; energy: number; medical: number };
  unmet_need: { food: number; energy: number; medical: number };
  fulfilment_ratio: { food: number; energy: number; medical: number };
  jain_fairness: { food: number; energy: number; medical: number };
}

export type ScenarioEventType =
  | 'zone_hazard_set'
  | 'zone_status_override'
  | 'road_block'
  | 'shelter_status'
  | 'shelter_capacity'
  | 'population_surge'
  | 'stock_shock'
  | 'comms_blackout'
  | 'mitigation_set'
  | 'add_hazard_type';
