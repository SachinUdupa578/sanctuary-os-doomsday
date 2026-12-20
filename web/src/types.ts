export interface UniverseSummary {
  id: string; name: string; x: number; y: number; z: number;
  quantum_stability: number; ambient_radiation: number;
  star_system_count: number; wormhole_degree: number;
  dedicated_safe_zone: boolean; safe_zone_label?: string | null;
}
export interface Planet {
  id: string; name: string; universe_id: string; star_system_id: string;
  x: number; y: number; z: number; orbit_radius: number; orbit_speed: number;
  planet_radius: number; biome: string; state: string; hazard_level: number;
  structural_integrity: number; power_stability: number; atmospheric_shield: number;
  accommodation_cap: number; accommodation_used: number; food_cap: number; food_used: number;
  energy_cap: number; energy_used: number; medical_cap: number; medical_used: number;
  safety?: SafetyEvaluation;
}
export interface StarSystem {
  id: string; name: string; universe_id: string; x: number; y: number; z: number;
  planet_count: number; hyperlane_degree: number; is_wormhole_gate: boolean; planets: Planet[];
}
export interface WormholeBridge { edge_id: string; source_universe: string; target_universe: string; source_planet_id: string; target_planet_id: string }
export interface UniverseDetail extends UniverseSummary { star_systems: StarSystem[] }
export interface SafetyEvaluation {
  planet_id: string; status: 'SAFE' | 'AT_RISK' | 'UNSAFE'; score: number;
  checks: { metric: string; value: number | string; threshold: number | string; passed: boolean }[];
  failure_reasons: string[]; crisis_level: string;
}
export interface Hero {
  id: string; name: string; callsign: string | null; alias: string; role: string;
  gender: 'Male' | 'Female'; voice_vibe: string; voice_label: string;
  voice_profile: { name: string; label: string; rate: string; pitch: string };
  browser_voice: { rate: number; pitch: number };
  avatar_path: string; portrait_key: string;
  strengths: string[]; resistances: string[];
  carrying_capacity: number; speed: number; inter_universe: boolean;
  active_task_count: number; status: string; current_mission_ids: string[];
}
export interface Segment {
  planet_id: string; civilian_count: number; route: string[]; route_edges: string[];
  destination_universe_id?: string; required_final_universe_id?: string;
  required_final_planet_id: string; status: string; phase: number;
  phase2_segments?: { planet_id: string; civilian_count: number; route: string[]; status: string; destination_universe_id?: string }[];
}
export interface Mission {
  mission_id: string; alert_id: string; hero_id: string; hero_name: string; destination_universe?: string; severity?: string;
  hero_portrait: string; source_zone: string; destination_zone: string; route_notes: string;
  origin_planet_id: string; origin_universe: string; hazard_type: string;
  civilian_count: number; routed_count: number;
  unmet_needs: { resource: string; required: number; available: number; shortfall: number }[];
  route_mode: string; phase_order: number[]; segments: Segment[];
  assignment_scores: { hero_id: string; score: number }[];
  assignment_reasoning: string; status: string; accepted: boolean; acknowledged?: boolean; dispatched?: boolean;
  boarded?: boolean; progress_pct?: number; eta_seconds?: number; created_at: string;
}
export interface Alert {
  alert_id: string; guest_id: string; source_planet_id: string; origin_universe: string;
  origin_star_system: string; civilian_count: number; hazard_type: string;
  status: string; source_zone?: string; source_star_system?: string;
  severity?: string; custom_notes?: string; caller_gender?: 'Male' | 'Female'; created_at: string;
}
export interface Telemetry {
  multiverse_stability_pct: number; active_crisis_level: string;
  active_crisis_config: Record<string, string | number>; active_alerts_count: number;
  evacuees_in_transit: number; evacuees_staged: number; evacuees_secured: number;
  unmet_needs_total: number; active_transport_hazards: number; route_compute_latency_ms: number;
  avg_shelter_utilization_pct: number;
  active_convoy_positions: { mission_id: string; hero_id: string; route: string[]; civilian_count: number; phase: number; status: string;
    progress_pct: number; origin_planet_id?: string; destination_planet_id?: string;
    destination_universe_id?: string; required_final_universe_id?: string;
    hero_name?: string; hazard_type?: string; eta_seconds?: number }[];
  active_hazard_edges: { id: string; source: string; target: string; kind: string; hazard: string | null; risk: number }[];
  hero_roster: Hero[];
  series: Record<string, (number | string)[]>; server_time: string;
}
export interface CommandEvent { id: number; type: string; created_at: string; payload: Record<string, any> }

export type CommsEventType = 'evacuation_order' | 'dispatch' | 'status_update' | 'mission_complete' | 'alert' | 'hero_accepted' | 'hero_completed';
export interface BriefingRequest {
  hero_id?: string; speaker_type?: 'hero' | 'civilian_sos' | 'director_order'; target_channel?: 'dashboard' | 'hero'; caller_gender?: 'Male' | 'Female';
  source_dock?: string; event_type: CommsEventType;
  source_zone?: string; destination_zone?: string; safe_zone?: string;
  threat_type?: string; incident?: string; route_notes?: string | string[];
  eta?: string; priority?: string; assigned_units?: string | string[];
  evacuee_count?: number; civilian_count?: number; custom_notes?: string;
  raw_text?: string; mission_id?: string;
}
export interface BriefingResponse {
  hero_id: string | null; hero: Hero | null; speaker?: Record<string, unknown>;
  speaker_type?: string; target_channel?: 'dashboard' | 'hero'; speaker_gender?: 'Male' | 'Female'; voice_name?: string | null;
  event_type: CommsEventType; event_label: string;
  script: string; audio_url: string | null; cache_id: string | null; audio_error: string | null;
}
export interface CommsCallItem extends BriefingRequest { id: string; display_label?: string }
