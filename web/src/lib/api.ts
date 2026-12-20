import type { Alert, BriefingRequest, BriefingResponse, Hero, Mission, SafetyEvaluation, Telemetry, UniverseDetail, UniverseSummary, WormholeBridge } from '../types';
import { resolveApiBaseUrl, VITE_DEFAULT_API_BASE } from '../../../shared/networkConfig';

export const API_BASE_URL = resolveApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL as string | undefined,
  import.meta.env.DEV ? '' : VITE_DEFAULT_API_BASE,
);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export const api = {
  telemetry: () => request<Telemetry>('/api/telemetry'),
  dashboard: () => request<{ telemetry: Telemetry; heroes: Hero[]; alerts: Alert[]; missions: Mission[] }>('/api/dashboard'),
  universes: () => request<{ universe_count: number; star_system_count: number; planet_count: number; universes: UniverseSummary[]; wormhole_bridges: WormholeBridge[] }>('/api/multiverse'),
  universe: (id: string) => request<UniverseDetail>(`/api/universes/${encodeURIComponent(id)}`),
  planet: (id: string) => request<{ safety: SafetyEvaluation } & Record<string, any>>(`/api/planets/${encodeURIComponent(id)}`),
  heroes: () => request<Hero[]>('/api/heroes'),
  hero: (id: string) => request<Hero>(`/api/heroes/${encodeURIComponent(id)}`),
  alerts: () => request<Alert[]>('/api/alerts'),
  missions: () => request<Mission[]>('/api/missions'),
  options: () => request<{ id: string; name: string; dedicated_safe_zone?: boolean; safe_zone_label?: string | null }[]>('/api/universe-options'),
  locations: (id: string) => request<{ star_systems: { id: string; name: string; planets: { id: string; name: string; state: string }[] }[] }>(`/api/universes/${encodeURIComponent(id)}/locations`),
  guestLogin: (display_name = 'Guest') => request<{ guest_id: string }>('/api/guest/login', { method: 'POST', body: JSON.stringify({ display_name }) }),
  alert: (body: { guest_id: string; source_planet_id: string; civilian_count: number; hazard_type: string; severity?: string; custom_notes?: string; caller_gender?: 'Male' | 'Female' }) => request<any>('/api/alerts', { method: 'POST', body: JSON.stringify(body) }),
  dispatch: (missionId: string) => request<Mission>(`/api/missions/${missionId}/dispatch`, { method: 'POST' }),
  acknowledge: (heroId: string, missionId: string) => request<Mission>(`/api/heroes/${heroId}/missions/${missionId}/acknowledge`, { method: 'POST' }),
  accept: (heroId: string, missionId: string) => request<Mission>(`/api/heroes/${heroId}/missions/${missionId}/accept`, { method: 'POST' }),
  boarded: (heroId: string, missionId: string) => request<Mission>(`/api/heroes/${heroId}/missions/${missionId}/boarded`, { method: 'POST' }),
  statusPing: (heroId: string, note = 'Field channel nominal') => request<any>(`/api/heroes/${heroId}/status-ping?note=${encodeURIComponent(note)}`, { method: 'POST' }),
  trackingSpeed: (heroId: string, missionId: string, mode: '1x' | '3x' | 'jump') => request<Mission>(`/api/heroes/${heroId}/missions/${missionId}/speed`, { method: 'POST', body: JSON.stringify({ mode }) }),
  complete: (heroId: string, missionId: string) => request<any>(`/api/heroes/${heroId}/missions/${missionId}/complete`, { method: 'POST' }),
  heroMissions: (heroId: string) => request<Mission[]>(`/api/heroes/${heroId}/missions`),
  briefing: (heroId: string) => request<{ hero: Hero; avatar_path: string; voice_profile: Hero['voice_profile'] }>(`/api/hero/${heroId}/briefing`),
  health: () => request<{ connected_civilian_devices: number; connected_hero_devices: number; connected_dashboard_devices: number; lan_ipv4: string | null; lan_backend_url: string | null }>('/health'),
  events: () => request<CommandEvent[]>('/api/events?limit=100'),
  speak: (body: BriefingRequest) => request<BriefingResponse>('/api/briefing/speak', { method: 'POST', body: JSON.stringify(body) }),
  whatIf: (scenario: string) => request<any>(`/api/multiverse/what-if/${scenario}`, { method: 'POST' }),
  hazard: (hazard_type?: string) => request<any>('/api/hazards/spawn', { method: 'POST', body: JSON.stringify({ hazard_type }) }),
  burst: (count = 5) => request<any>('/api/demo/burst', { method: 'POST', body: JSON.stringify({ count }) }),
  reset: () => request<any>('/api/reset', { method: 'POST' }),
};
