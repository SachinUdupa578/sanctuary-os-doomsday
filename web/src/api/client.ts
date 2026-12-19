import type {
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  AssignmentStatus,
  Depot,
  HazardReport,
  HazardReviewStatus,
  HealthData,
  ResourceAllocationData,
  RoutePlanResponseData,
  ScenarioEventType,
  Shelter,
  SimulationHistoryRow,
  SimulationState,
  SosPriority,
  SosReport,
  StatePollResponse,
  SupplyNeed,
  Zone,
  ZoneStatus,
} from '../types/api';

const DEFAULT_BASE_URL = 'http://127.0.0.1:8000';
const CLIENT_ID_STORAGE_KEY = 'sanctuary_web_client_id';

export function getApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return (envUrl && envUrl.trim().length > 0 ? envUrl.trim() : DEFAULT_BASE_URL).replace(/\/+$/, '');
}

export function getCoordinatorToken(): string {
  const token = import.meta.env.VITE_COORDINATOR_TOKEN as string | undefined;
  return token && token.trim().length > 0 ? token.trim() : 'sanctuary-demo-token';
}

export function getClientId(): string {
  let id = localStorage.getItem(CLIENT_ID_STORAGE_KEY);
  if (!id) {
    id = `web-${generateUuid().slice(0, 8)}`;
    localStorage.setItem(CLIENT_ID_STORAGE_KEY, id);
  }
  return id;
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export class SanctuaryApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  state_version?: number;
  scenario_generation?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    state_version?: number,
    scenario_generation?: number,
  ) {
    super(message);
    this.name = 'SanctuaryApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.state_version = state_version;
    this.scenario_generation = scenario_generation;
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    coordinator?: boolean;
  } = {},
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.coordinator) {
    headers['X-Coordinator-Token'] = getCoordinatorToken();
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    throw new SanctuaryApiError(
      0,
      'NETWORK_UNREACHABLE',
      err instanceof Error ? `Backend unreachable: ${err.message}` : 'Backend unreachable',
    );
  }

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new SanctuaryApiError(res.status, 'INVALID_JSON', `Invalid JSON response (${res.status})`);
    }
  }

  if (!res.ok) {
    const env = parsed as Partial<ApiErrorEnvelope> | null;
    if (env && env.error) {
      throw new SanctuaryApiError(
        res.status,
        env.error.code || `HTTP_${res.status}`,
        env.error.message || `Request failed with status ${res.status}`,
        env.error.details,
        env.state_version,
        env.scenario_generation,
      );
    }
    throw new SanctuaryApiError(res.status, `HTTP_${res.status}`, `Request failed with status ${res.status}`);
  }

  return parsed as T;
}

export const api = {
  getHealth: () => requestJson<ApiSuccessEnvelope<HealthData>>('/api/health'),

  pollState: (sinceVersion?: number) => {
    const qs = sinceVersion !== undefined && sinceVersion >= 0 ? `?since_version=${sinceVersion}` : '';
    return requestJson<StatePollResponse>(`/api/state${qs}`);
  },

  getMetrics: () => requestJson<ApiSuccessEnvelope<Record<string, unknown>>>('/api/metrics'),

  getSimulation: () =>
    requestJson<ApiSuccessEnvelope<SimulationState & { thresholds?: Record<string, number> }>>('/api/simulation'),

  getSimulationHistory: (limit = 100) =>
    requestJson<ApiSuccessEnvelope<SimulationHistoryRow[]>>(`/api/simulation/history?limit=${limit}`),

  controlSimulation: (
    action: 'start' | 'pause',
    tickIntervalMs: number,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) =>
    requestJson<ApiSuccessEnvelope<SimulationState>>('/api/simulation/control', {
      method: 'POST',
      coordinator: true,
      body: {
        action,
        tick_interval_ms: tickIntervalMs,
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
      },
    }),

  stepSimulation: (expectedStateVersion: number, scenarioGeneration: number) =>
    requestJson<ApiSuccessEnvelope<Record<string, unknown>>>('/api/simulation/step', {
      method: 'POST',
      coordinator: true,
      body: {
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
      },
    }),

  applyScenario: (
    eventType: ScenarioEventType,
    payload: Record<string, unknown>,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) =>
    requestJson<ApiSuccessEnvelope<Record<string, unknown>>>('/api/scenario/apply', {
      method: 'POST',
      coordinator: true,
      body: {
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
        event_type: eventType,
        payload,
      },
    }),

  demoReset: (expectedStateVersion: number, scenarioGeneration: number) =>
    requestJson<ApiSuccessEnvelope<Record<string, unknown>>>('/api/demo/reset', {
      method: 'POST',
      coordinator: true,
      body: {
        confirm: true,
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
      },
    }),

  getZones: () => requestJson<ApiSuccessEnvelope<Zone[]>>('/api/zones'),

  overrideZone: (
    zoneId: string,
    overrideStatus: ZoneStatus | null,
    reason: string,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) =>
    requestJson<ApiSuccessEnvelope<Zone>>(`/api/zones/${encodeURIComponent(zoneId)}/override`, {
      method: 'PATCH',
      coordinator: true,
      body: {
        override_status: overrideStatus,
        reason,
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
      },
    }),

  getSosQueue: (status?: string) => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return requestJson<ApiSuccessEnvelope<SosReport[]>>(`/api/sos${qs}`);
  },

  createSos: (params: {
    scenario_generation: number;
    zone_id: string;
    group_size: number;
    injury_level: number;
    mobility_limit: number;
    supply_need: SupplyNeed;
    note: string;
  }) =>
    requestJson<ApiSuccessEnvelope<{ sos: SosReport; assignment: Record<string, unknown>; idempotent_replay?: boolean }>>(
      '/api/sos',
      {
        method: 'POST',
        body: {
          client_id: getClientId(),
          idempotency_key: generateUuid(),
          ...params,
        },
      },
    ),

  overrideSos: (
    sosId: string,
    manualPriority: SosPriority | null,
    reason: string,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) =>
    requestJson<ApiSuccessEnvelope<SosReport>>(`/api/sos/${encodeURIComponent(sosId)}/override`, {
      method: 'PATCH',
      coordinator: true,
      body: {
        manual_priority: manualPriority,
        reason,
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
      },
    }),

  planRoute: (zoneId: string, groupSize: number, preferredShelterId: string | null) =>
    requestJson<ApiSuccessEnvelope<RoutePlanResponseData>>('/api/routes/plan', {
      method: 'POST',
      body: {
        zone_id: zoneId,
        group_size: groupSize,
        preferred_shelter_id: preferredShelterId,
      },
    }),

  updateAssignment: (
    assignmentId: string,
    status: AssignmentStatus,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) =>
    requestJson<ApiSuccessEnvelope<Record<string, unknown>>>(`/api/assignments/${encodeURIComponent(assignmentId)}`, {
      method: 'PATCH',
      coordinator: true,
      body: {
        client_id: getClientId(),
        idempotency_key: generateUuid(),
        scenario_generation: scenarioGeneration,
        status,
        expected_state_version: expectedStateVersion,
      },
    }),

  reviewHazardReport: (
    reportId: string,
    reviewStatus: Extract<HazardReviewStatus, 'approved' | 'rejected'>,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) =>
    requestJson<ApiSuccessEnvelope<HazardReport>>(`/api/reports/hazard/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      coordinator: true,
      body: {
        review_status: reviewStatus,
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
      },
    }),

  getShelters: () => requestJson<ApiSuccessEnvelope<Shelter[]>>('/api/shelters'),

  updateShelterOccupancy: (
    shelterId: string,
    occupancyDelta: number,
    reason: string,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) =>
    requestJson<ApiSuccessEnvelope<Shelter>>(`/api/shelters/${encodeURIComponent(shelterId)}/occupancy`, {
      method: 'PATCH',
      coordinator: true,
      body: {
        client_id: getClientId(),
        idempotency_key: generateUuid(),
        scenario_generation: scenarioGeneration,
        expected_state_version: expectedStateVersion,
        occupancy_delta: occupancyDelta,
        reason,
      },
    }),

  getDepots: () => requestJson<ApiSuccessEnvelope<Depot[]>>('/api/depots'),

  previewResourceAllocation: () =>
    requestJson<ApiSuccessEnvelope<ResourceAllocationData>>('/api/resources/allocate', {
      method: 'POST',
      coordinator: true,
      body: { commit: false },
    }),

  commitResourceAllocation: (expectedStateVersion: number, scenarioGeneration: number) =>
    requestJson<ApiSuccessEnvelope<ResourceAllocationData>>('/api/resources/allocate', {
      method: 'POST',
      coordinator: true,
      body: {
        commit: true,
        expected_state_version: expectedStateVersion,
        scenario_generation: scenarioGeneration,
        client_id: getClientId(),
        idempotency_key: generateUuid(),
      },
    }),
};
