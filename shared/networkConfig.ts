/** Shared URL configuration for the Vite dashboard and Expo Go clients. */
export const EXPO_GO_DEFAULT_API_BASE = 'http://YOUR_PC_IP:8000';
export const VITE_DEFAULT_API_BASE = 'http://localhost:8000';
export const COMMAND_WEBSOCKET_PATH = '/ws/command';
export function resolveApiBaseUrl(configured?: string, fallback = ''): string {
  const value = (configured || fallback).trim();
  return value.replace(/\/+$/, '');
}

export function resolveWebSocketUrl(apiBaseUrl: string, configured?: string, path = COMMAND_WEBSOCKET_PATH): string {
  const explicit = (configured || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '') + (explicit.endsWith(path) ? '' : path);
  if (!apiBaseUrl) return path;
  return `${apiBaseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')}${path}`;
}
