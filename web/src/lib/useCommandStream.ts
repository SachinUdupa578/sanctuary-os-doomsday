import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { CommandEvent, Telemetry } from '../types';
import { resolveWebSocketUrl } from '../../../shared/networkConfig';

function mergeEvents(current: CommandEvent[], incoming: CommandEvent[]): CommandEvent[] {
  if (!incoming.length) return current;
  const reset = incoming.find((item) => item.type === 'MULTIVERSE_RESET');
  if (reset) return [reset];
  const merged = new Map(current.map((item) => [item.id, item]));
  incoming.forEach((item) => merged.set(item.id, item));
  return [...merged.values()].sort((a, b) => a.id - b.id).slice(-120);
}

export function useCommandStream() {
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [events, setEvents] = useState<CommandEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let disposed = false;
    let reconnectTimer = 0;
    let pollTimer = 0;
    let watchdogTimer = 0;
    let lastMessageAt = 0;
    let reconnectAttempt = 0;

    const restRefresh = async () => {
      try {
        const [snapshot, recentEvents] = await Promise.all([api.telemetry(), api.events()]);
        if (disposed) return;
        setTelemetry(snapshot);
        setEvents((current) => mergeEvents(current, recentEvents));
      } catch {
        if (!disposed) setConnected(false);
      }
    };

    // Poll continuously as a safety net, even while a WebSocket reports OPEN.
    // This covers half-open connections and networks that silently drop frames.
    void restRefresh();
    pollTimer = window.setInterval(() => { void restRefresh(); }, 2500);

    const getWebSocketUrl = () => {
      const explicitBackend = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
      const pageProtocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
      const browserBackend = `${pageProtocol}//${window.location.hostname}:8000`;
      const backendBase = explicitBackend || browserBackend;
      const configuredWs = import.meta.env.VITE_WS_URL as string | undefined;
      const base = resolveWebSocketUrl(backendBase, configuredWs);
      const separator = base.includes('?') ? '&' : '?';
      return `${base}${separator}client=dashboard`;
    };

    const connect = () => {
      if (disposed) return;
      let socket: WebSocket;
      try {
        socket = new WebSocket(getWebSocketUrl());
      } catch {
        scheduleReconnect();
        return;
      }
      socketRef.current = socket;

      socket.onopen = () => {
        if (disposed) return;
        reconnectAttempt = 0;
        lastMessageAt = Date.now();
        setConnected(true);
        setLatency(0);
      };
      socket.onmessage = (message) => {
        if (disposed) return;
        const receivedAt = Date.now();
        setLatency(Math.max(1, receivedAt - lastMessageAt));
        lastMessageAt = receivedAt;
        try {
          const payload = JSON.parse(message.data) as { telemetry?: Telemetry; events?: CommandEvent[] };
          if (payload.telemetry) setTelemetry(payload.telemetry);
          if (payload.events?.length) setEvents((current) => mergeEvents(current, payload.events ?? []));
        } catch {
          // REST polling remains active if a WebSocket frame is malformed.
        }
      };
      socket.onerror = () => {
        if (!disposed) setConnected(false);
      };
      socket.onclose = () => {
        if (disposed) return;
        setConnected(false);
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer) return;
      const delay = Math.min(15000, 1000 * (2 ** Math.min(reconnectAttempt, 4)));
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = 0;
        connect();
      }, delay);
    };

    connect();
    watchdogTimer = window.setInterval(() => {
      const socket = socketRef.current;
      if (socket?.readyState === WebSocket.OPEN && lastMessageAt && Date.now() - lastMessageAt > 7000) {
        // Force a reconnect when the socket is technically open but the server
        // has stopped delivering its 1 Hz telemetry frames.
        socket.close(4000, 'Telemetry heartbeat timeout');
      }
    }, 2000);

    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      window.clearInterval(pollTimer);
      window.clearInterval(watchdogTimer);
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'Dashboard unmounted');
    };
  }, []);

  return { telemetry, events, connected, latency };
}
