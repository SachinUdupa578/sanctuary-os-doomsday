import { useEffect, useRef, useState } from 'react';
import { apiRequest, WS_URL } from './api';

export interface MobileEvent {
  id: number;
  type: string;
  payload: Record<string, any>;
  created_at: string;
}

function mergeEvents(current: MobileEvent[], incoming: MobileEvent[]): MobileEvent[] {
  if (!incoming.length) return current;
  const reset = incoming.find((item) => item.type === 'MULTIVERSE_RESET');
  if (reset) return [reset];
  const merged = new Map(current.map((item) => [item.id, item]));
  incoming.forEach((item) => merged.set(item.id, item));
  return [...merged.values()].sort((a, b) => a.id - b.id).slice(-120);
}

export function useCommandStream(client: 'civilian' | 'hero' = 'civilian') {
  const [connected, setConnected] = useState(false);
  const [events, setEvents] = useState<MobileEvent[]>([]);
  const [telemetry, setTelemetry] = useState<any>(null);
  const socketRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let watchdogTimer: ReturnType<typeof setInterval> | undefined;
    let lastMessageAt = 0;
    let retryAttempt = 0;

    const poll = async () => {
      try {
        const [state, recentEvents] = await Promise.all([
          apiRequest<any>('/api/telemetry'),
          apiRequest<MobileEvent[]>('/api/events?limit=120'),
        ]);
        if (!active) return;
        setTelemetry(state);
        setEvents((current) => mergeEvents(current, recentEvents));
      } catch {
        if (active) setConnected(false);
      }
    };

    // Keep REST polling active even when WebSocket is OPEN. It is the fallback
    // for half-open Wi-Fi sockets and mobile networks that silently drop frames.
    void poll();
    pollTimer = setInterval(() => { void poll(); }, 2500);

    const scheduleReconnect = () => {
      if (!active || retryTimer) return;
      const delay = Math.min(15000, 1000 * (2 ** Math.min(retryAttempt, 4)));
      retryAttempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        connect();
      }, delay);
    };

    const connect = () => {
      if (!active) return;
      let socket: WebSocket;
      try {
        const separator = WS_URL.includes('?') ? '&' : '?';
        socket = new WebSocket(`${WS_URL}${separator}client=${client}`);
      } catch {
        scheduleReconnect();
        return;
      }
      socketRef.current = socket;
      socket.onopen = () => {
        if (!active) return;
        retryAttempt = 0;
        lastMessageAt = Date.now();
        setConnected(true);
      };
      socket.onmessage = (event) => {
        if (!active) return;
        lastMessageAt = Date.now();
        try {
          const frame = JSON.parse(event.data);
          if (frame.telemetry) setTelemetry(frame.telemetry);
          if (frame.events?.length) setEvents((current) => mergeEvents(current, frame.events));
        } catch {
          // The REST fallback remains available for malformed or old frames.
        }
      };
      socket.onerror = () => { if (active) setConnected(false); };
      socket.onclose = () => {
        if (active) {
          setConnected(false);
          scheduleReconnect();
        }
      };
    };

    connect();
    watchdogTimer = setInterval(() => {
      const socket = socketRef.current;
      if (socket?.readyState === WebSocket.OPEN && lastMessageAt && Date.now() - lastMessageAt > 7000) {
        socket.close(4000, 'Telemetry heartbeat timeout');
      }
    }, 2000);

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (watchdogTimer) clearInterval(watchdogTimer);
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'Mobile screen unmounted');
    };
  }, [client]);

  return { connected, events, telemetry };
}
