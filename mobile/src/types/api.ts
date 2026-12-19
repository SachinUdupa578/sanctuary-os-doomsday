export type ZoneStatus = 'safe' | 'warning' | 'dangerous';
export type ShelterDerivedStatus = 'open' | 'full' | 'compromised';
export type SosPriority = 'routine' | 'urgent' | 'immediate';
export type SosStatus = 'open' | 'assigned' | 'en_route' | 'resolved' | 'unroutable' | 'cancelled';
export type AssignmentStatus = 'assigned' | 'en_route' | 'arrived' | 'no_route' | 'cancelled';
export type SupplyNeed = 'none' | 'food' | 'energy' | 'medical' | 'all';

export interface Zone {
  id: string;
  name: string;
  x: number;
  y: number;
  hazard_intensity: number;
  current_status: ZoneStatus;
  override_status: ZoneStatus | null;
  effective_status: ZoneStatus;
  predicted_next_status: ZoneStatus;
}

export interface Road {
  id: string;
  from_zone_id: string;
  to_zone_id: string;
  distance_units: number;
  is_blocked: boolean;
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
  operational_status: 'open' | 'compromised';
  shelter_status: ShelterDerivedStatus;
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
  predicted_priority: SosPriority;
  effective_priority: SosPriority;
  status: SosStatus;
  created_at?: string;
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
  reroute_reason?: string | null;
}

export interface StateSnapshotData {
  simulation: {
    simulation_tick: number;
    simulation_running: boolean;
    tick_interval_ms: number;
    comms_blackout: boolean;
  };
  zones: Zone[];
  roads: Road[];
  shelters: Shelter[];
  sos_reports: SosReport[];
  assignments: Assignment[];
}

export interface StatePollResponse {
  changed: boolean;
  state_version: number;
  scenario_generation: number;
  data?: StateSnapshotData;
}

export interface OutboxItem {
  id: string;
  client_id: string;
  idempotency_key: string;
  scenario_generation: number;
  method: 'POST';
  path: '/api/sos' | '/api/reports/hazard';
  body: Record<string, unknown>;
  status: 'queued' | 'sending' | 'synced' | 'failed';
  attempts: number;
  last_error: string | null;
  error_code?: string | null;
  created_at: string;
}

export interface CachedRoute {
  sos_id: string;
  assignment: Assignment;
  shelter_name: string;
  state_version: number;
  saved_at: string;
}
