import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AssignmentStatus, StatePollResponse } from '../types/api';

const STORAGE_BASE_URL_KEY = 'sanctuary_mobile_api_base_url';
const STORAGE_CLIENT_ID_KEY = 'sanctuary_mobile_client_id';

const DEFAULT_ENV_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL && process.env.EXPO_PUBLIC_API_BASE_URL.trim().length > 0
    ? process.env.EXPO_PUBLIC_API_BASE_URL.trim()
    : 'http://192.168.1.100:8000';

export function generateUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function getApiBaseUrl(): Promise<string> {
  const override = await AsyncStorage.getItem(STORAGE_BASE_URL_KEY);
  const url = override && override.trim().length > 0 ? override.trim() : DEFAULT_ENV_URL;
  return url.replace(/\/+$/, '');
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/+$/, '');
  await AsyncStorage.setItem(STORAGE_BASE_URL_KEY, cleaned);
  return cleaned;
}

export async function getMobileClientId(): Promise<string> {
  let id = await AsyncStorage.getItem(STORAGE_CLIENT_ID_KEY);
  if (!id) {
    id = `mobile-${generateUuid().slice(0, 8)}`;
    await AsyncStorage.setItem(STORAGE_CLIENT_ID_KEY, id);
  }
  return id;
}

export class MobileApiError extends Error {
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
    this.name = 'MobileApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.state_version = state_version;
    this.scenario_generation = scenario_generation;
  }
}

export async function mobileFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const baseUrl = await getApiBaseUrl();
  const url = `${baseUrl}${path}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Client-Type': 'mobile',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    throw new MobileApiError(
      0,
      'NETWORK_UNREACHABLE',
      err instanceof Error ? err.message : 'Network request failed',
    );
  }

  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new MobileApiError(res.status, 'INVALID_JSON', `Invalid response (${res.status})`);
    }
  }

  if (!res.ok) {
    const errObj = parsed?.error as { code?: string; message?: string; details?: Record<string, unknown> } | undefined;
    if (errObj) {
      throw new MobileApiError(
        res.status,
        errObj.code || `HTTP_${res.status}`,
        errObj.message || `Request failed (${res.status})`,
        errObj.details,
        typeof parsed?.state_version === 'number' ? parsed.state_version : undefined,
        typeof parsed?.scenario_generation === 'number' ? parsed.scenario_generation : undefined,
      );
    }
    throw new MobileApiError(res.status, `HTTP_${res.status}`, `HTTP ${res.status}`);
  }

  return parsed as T;
}

export const mobileApi = {
  pollState: (sinceVersion?: number) => {
    const qs = sinceVersion !== undefined && sinceVersion > 0 ? `?since_version=${sinceVersion}` : '';
    return mobileFetch<StatePollResponse>(`/api/state${qs}`);
  },

  submitRawOutboxItem: (path: string, body: Record<string, unknown>) =>
    mobileFetch<{ state_version: number; scenario_generation: number; data: Record<string, unknown> }>(path, {
      method: 'POST',
      body,
    }),

  updateAssignment: async (
    assignmentId: string,
    status: AssignmentStatus,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) => {
    const clientId = await getMobileClientId();
    return mobileFetch(`/api/assignments/${encodeURIComponent(assignmentId)}`, {
      method: 'PATCH',
      body: {
        client_id: clientId,
        idempotency_key: generateUuid(),
        scenario_generation: scenarioGeneration,
        status,
        expected_state_version: expectedStateVersion,
      },
    });
  },

  updateShelterOccupancy: async (
    shelterId: string,
    occupancyDelta: number,
    reason: string,
    expectedStateVersion: number,
    scenarioGeneration: number,
  ) => {
    const clientId = await getMobileClientId();
    return mobileFetch(`/api/shelters/${encodeURIComponent(shelterId)}/occupancy`, {
      method: 'PATCH',
      body: {
        client_id: clientId,
        idempotency_key: generateUuid(),
        scenario_generation: scenarioGeneration,
        expected_state_version: expectedStateVersion,
        occupancy_delta: occupancyDelta,
        reason,
      },
    });
  },
};
