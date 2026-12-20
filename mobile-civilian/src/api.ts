import { EXPO_GO_DEFAULT_API_BASE, resolveApiBaseUrl, resolveWebSocketUrl } from '../../shared/networkConfig';

export let API_BASE_URL = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL, EXPO_GO_DEFAULT_API_BASE);
export let WS_URL = resolveWebSocketUrl(API_BASE_URL, process.env.EXPO_PUBLIC_WS_URL);

export function setServerAddress(value: string): void {
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) throw new Error('Enter a complete URL, for example http://192.168.1.20:8000');
  API_BASE_URL = resolveApiBaseUrl(trimmed);
  WS_URL = resolveWebSocketUrl(API_BASE_URL, process.env.EXPO_PUBLIC_WS_URL);
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}
