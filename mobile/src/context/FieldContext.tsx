import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  generateUuid,
  getApiBaseUrl,
  getMobileClientId,
  MobileApiError,
  mobileApi,
  setApiBaseUrl,
} from '../api/client';
import type { CachedRoute, OutboxItem, StateSnapshotData } from '../types/api';

const OUTBOX_STORAGE_KEY = 'sanctuary_mobile_outbox_v1';
const CACHED_ROUTE_KEY = 'sanctuary_mobile_cached_route_v1';
const ACTIVE_SOS_ID_KEY = 'sanctuary_mobile_active_sos_id_v1';

export type ConnectionStatus = 'online' | 'offline' | 'blackout';

interface RerouteBanner {
  route_version: number;
  shelter_id: string | null;
  reroute_reason: string;
}

interface FieldContextValue {
  snapshot: StateSnapshotData | null;
  stateVersion: number;
  scenarioGeneration: number;
  connectionStatus: ConnectionStatus;
  baseUrl: string;
  updateBaseUrl: (url: string) => Promise<void>;
  clientId: string;
  activeSosId: string | null;
  setActiveSosId: (id: string | null) => Promise<void>;
  cachedRoute: CachedRoute | null;
  rerouteBanner: RerouteBanner | null;
  dismissRerouteBanner: () => void;
  outbox: OutboxItem[];
  pendingOutboxCount: number;
  enqueueOrSend: (
    path: '/api/sos' | '/api/reports/hazard',
    bodyWithoutMeta: Record<string, unknown>,
  ) => Promise<{ ok: boolean; queued: boolean; data?: Record<string, unknown>; error?: string }>;
  flushOutboxNow: () => Promise<void>;
  resubmitStaleItem: (itemId: string) => Promise<void>;
  removeOutboxItem: (itemId: string) => Promise<void>;
  refreshNow: () => Promise<void>;
}

const FieldContext = createContext<FieldContextValue | undefined>(undefined);

export const FieldProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [snapshot, setSnapshot] = useState<StateSnapshotData | null>(null);
  const [stateVersion, setStateVersion] = useState<number>(0);
  const [scenarioGeneration, setScenarioGeneration] = useState<number>(1);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('offline');
  const [baseUrl, setBaseUrlState] = useState<string>('');
  const [clientId, setClientId] = useState<string>('mobile-init');
  const [activeSosId, setActiveSosIdState] = useState<string | null>(null);
  const [cachedRoute, setCachedRoute] = useState<CachedRoute | null>(null);
  const [rerouteBanner, setRerouteBanner] = useState<RerouteBanner | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);

  const versionRef = useRef<number>(0);
  const genRef = useRef<number>(1);
  const activeSosRef = useRef<string | null>(null);
  const prevRouteRef = useRef<{ route_version: number; shelter_id: string | null } | null>(null);
  const flushingRef = useRef<boolean>(false);
  const pollingRef = useRef<boolean>(false);

  const persistOutbox = useCallback(async (items: OutboxItem[]) => {
    setOutbox(items);
    await AsyncStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items));
  }, []);

  const setActiveSosId = useCallback(async (id: string | null) => {
    setActiveSosIdState(id);
    activeSosRef.current = id;
    prevRouteRef.current = null;
    if (id) {
      await AsyncStorage.setItem(ACTIVE_SOS_ID_KEY, id);
    } else {
      await AsyncStorage.removeItem(ACTIVE_SOS_ID_KEY);
    }
  }, []);

  // Load persisted client_id, baseUrl, outbox, cachedRoute, activeSosId on mount
  useEffect(() => {
    (async () => {
      const [cid, url, rawOutbox, rawRoute, savedSosId] = await Promise.all([
        getMobileClientId(),
        getApiBaseUrl(),
        AsyncStorage.getItem(OUTBOX_STORAGE_KEY),
        AsyncStorage.getItem(CACHED_ROUTE_KEY),
        AsyncStorage.getItem(ACTIVE_SOS_ID_KEY),
      ]);
      setClientId(cid);
      setBaseUrlState(url);
      if (savedSosId) {
        setActiveSosIdState(savedSosId);
        activeSosRef.current = savedSosId;
      }
      if (rawOutbox) {
        try {
          setOutbox(JSON.parse(rawOutbox) as OutboxItem[]);
        } catch {
          // ignore corrupt storage
        }
      }
      if (rawRoute) {
        try {
          setCachedRoute(JSON.parse(rawRoute) as CachedRoute);
        } catch {
          // ignore corrupt storage
        }
      }
    })();
  }, []);

  const flushOutboxNow = useCallback(async () => {
    if (flushingRef.current) return;
    flushingRef.current = true;
    try {
      const raw = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
      const current: OutboxItem[] = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
      const queue = current.filter((item) => item.status === 'queued');
      if (queue.length === 0) return;

      let updated = [...current];
      for (const item of queue) {
        updated = updated.map((x) => (x.id === item.id ? { ...x, status: 'sending', attempts: x.attempts + 1 } : x));
        await persistOutbox(updated);

        try {
          const res = await mobileApi.submitRawOutboxItem(item.path, item.body);
          updated = updated.map((x) => (x.id === item.id ? { ...x, status: 'synced', last_error: null } : x));
          await persistOutbox(updated);

          if (item.path === '/api/sos') {
            const sosObj = res.data?.sos as { id?: string } | undefined;
            if (sosObj?.id) {
              await setActiveSosId(sosObj.id);
            }
          }
        } catch (err) {
          if (err instanceof MobileApiError) {
            if (err.code === 'COMMS_BLACKOUT' || err.code === 'NETWORK_UNREACHABLE') {
              updated = updated.map((x) =>
                x.id === item.id
                  ? { ...x, status: 'queued', error_code: err.code, last_error: err.message }
                  : x,
              );
              await persistOutbox(updated);
              setConnectionStatus(err.code === 'COMMS_BLACKOUT' ? 'blackout' : 'offline');
              break; // Stop FIFO flush until comms return
            }
            if (err.code === 'STALE_GENERATION') {
              updated = updated.map((x) =>
                x.id === item.id
                  ? { ...x, status: 'failed', error_code: 'STALE_GENERATION', last_error: err.message }
                  : x,
              );
              await persistOutbox(updated);
              continue;
            }
            updated = updated.map((x) =>
              x.id === item.id
                ? { ...x, status: 'failed', error_code: err.code, last_error: err.message }
                : x,
            );
            await persistOutbox(updated);
          } else {
            updated = updated.map((x) =>
              x.id === item.id ? { ...x, status: 'queued', last_error: 'Network error' } : x,
            );
            await persistOutbox(updated);
            break;
          }
        }
      }
    } finally {
      flushingRef.current = false;
    }
  }, [persistOutbox, setActiveSosId]);

  const updateRouteCacheAndCheckReroute = useCallback(
    async (data: StateSnapshotData, stateVer: number) => {
      const targetSosId =
        activeSosRef.current ??
        data.sos_reports.find((s) => s.client_id === clientId && s.status !== 'resolved' && s.status !== 'cancelled')
          ?.id ??
        null;

      if (!targetSosId) return;
      if (!activeSosRef.current) {
        await setActiveSosId(targetSosId);
      }

      const asg = data.assignments.find((a) => a.sos_id === targetSosId);
      if (!asg) return;

      // Detect reroute
      if (prevRouteRef.current) {
        if (
          asg.route_version > prevRouteRef.current.route_version ||
          (asg.shelter_id && asg.shelter_id !== prevRouteRef.current.shelter_id)
        ) {
          setRerouteBanner({
            route_version: asg.route_version,
            shelter_id: asg.shelter_id,
            reroute_reason: asg.reroute_reason || 'Route updated by S.H.I.E.L.D. re-planner',
          });
        }
      }
      prevRouteRef.current = { route_version: asg.route_version, shelter_id: asg.shelter_id };

      if (asg.status === 'assigned' || asg.status === 'en_route') {
        const shelter = data.shelters.find((sh) => sh.id === asg.shelter_id);
        const cached: CachedRoute = {
          sos_id: targetSosId,
          assignment: asg,
          shelter_name: shelter?.name ?? asg.shelter_id ?? 'Unknown Shelter',
          state_version: stateVer,
          saved_at: new Date().toISOString(),
        };
        setCachedRoute(cached);
        await AsyncStorage.setItem(CACHED_ROUTE_KEY, JSON.stringify(cached));
      }
    },
    [clientId, setActiveSosId],
  );

  const pollOnce = useCallback(
    async (forceFull = false) => {
      if (pollingRef.current && !forceFull) return;
      pollingRef.current = true;
      try {
        const since = forceFull || versionRef.current === 0 ? undefined : versionRef.current;
        const res = await mobileApi.pollState(since);
        setConnectionStatus('online');
        setStateVersion(res.state_version);
        setScenarioGeneration(res.scenario_generation);
        versionRef.current = res.state_version;
        genRef.current = res.scenario_generation;

        if (res.changed && res.data) {
          setSnapshot(res.data);
          await updateRouteCacheAndCheckReroute(res.data, res.state_version);
        }

        // Flush FIFO outbox when online
        void flushOutboxNow();
      } catch (err) {
        if (err instanceof MobileApiError && err.code === 'COMMS_BLACKOUT') {
          setConnectionStatus('blackout');
        } else {
          setConnectionStatus('offline');
        }
      } finally {
        pollingRef.current = false;
      }
    },
    [flushOutboxNow, updateRouteCacheAndCheckReroute],
  );

  useEffect(() => {
    void pollOnce(true);
    const timer = setInterval(() => {
      void pollOnce(false);
    }, 2000);
    return () => clearInterval(timer);
  }, [pollOnce]);

  const refreshNow = useCallback(async () => {
    await pollOnce(true);
  }, [pollOnce]);

  const updateBaseUrl = useCallback(
    async (url: string) => {
      const cleaned = await setApiBaseUrl(url);
      setBaseUrlState(cleaned);
      versionRef.current = 0;
      await pollOnce(true);
    },
    [pollOnce],
  );

  const enqueueOrSend = useCallback(
    async (path: '/api/sos' | '/api/reports/hazard', bodyWithoutMeta: Record<string, unknown>) => {
      const cid = await getMobileClientId();
      const idempotencyKey = generateUuid();
      const gen = genRef.current;
      const fullBody = {
        client_id: cid,
        idempotency_key: idempotencyKey,
        scenario_generation: gen,
        ...bodyWithoutMeta,
      };

      try {
        const res = await mobileApi.submitRawOutboxItem(path, fullBody);
        setConnectionStatus('online');
        if (path === '/api/sos') {
          const sosObj = res.data?.sos as { id?: string } | undefined;
          if (sosObj?.id) {
            await setActiveSosId(sosObj.id);
          }
        }
        await refreshNow();
        return { ok: true, queued: false, data: res.data };
      } catch (err) {
        if (err instanceof MobileApiError) {
          if (err.code === 'COMMS_BLACKOUT' || err.code === 'NETWORK_UNREACHABLE') {
            setConnectionStatus(err.code === 'COMMS_BLACKOUT' ? 'blackout' : 'offline');
            const newItem: OutboxItem = {
              id: generateUuid(),
              client_id: cid,
              idempotency_key: idempotencyKey,
              scenario_generation: gen,
              method: 'POST',
              path,
              body: fullBody,
              status: 'queued',
              attempts: 1,
              last_error: err.message,
              error_code: err.code,
              created_at: new Date().toISOString(),
            };
            const raw = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
            const current: OutboxItem[] = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
            await persistOutbox([...current, newItem]);
            return { ok: false, queued: true, error: `${err.code}: Queued in Offline Outbox` };
          }
          return { ok: false, queued: false, error: `[${err.code}] ${err.message}` };
        }
        return { ok: false, queued: false, error: 'Failed to submit request.' };
      }
    },
    [persistOutbox, refreshNow, setActiveSosId],
  );

  const resubmitStaleItem = useCallback(
    async (itemId: string) => {
      const raw = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
      const current: OutboxItem[] = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
      const newGen = genRef.current;
      const newKey = generateUuid();
      const updated = current.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          scenario_generation: newGen,
          idempotency_key: newKey,
          body: {
            ...item.body,
            scenario_generation: newGen,
            idempotency_key: newKey,
          },
          status: 'queued' as const,
          last_error: null,
          error_code: null,
        };
      });
      await persistOutbox(updated);
      await flushOutboxNow();
    },
    [flushOutboxNow, persistOutbox],
  );

  const removeOutboxItem = useCallback(
    async (itemId: string) => {
      const raw = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
      const current: OutboxItem[] = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
      await persistOutbox(current.filter((x) => x.id !== itemId));
    },
    [persistOutbox],
  );

  const pendingOutboxCount = outbox.filter((x) => x.status === 'queued' || x.status === 'failed').length;

  return (
    <FieldContext.Provider
      value={{
        snapshot,
        stateVersion,
        scenarioGeneration,
        connectionStatus,
        baseUrl,
        updateBaseUrl,
        clientId,
        activeSosId,
        setActiveSosId,
        cachedRoute,
        rerouteBanner,
        dismissRerouteBanner: () => setRerouteBanner(null),
        outbox,
        pendingOutboxCount,
        enqueueOrSend,
        flushOutboxNow,
        resubmitStaleItem,
        removeOutboxItem,
        refreshNow,
      }}
    >
      {children}
    </FieldContext.Provider>
  );
};

export function useField(): FieldContextValue {
  const ctx = useContext(FieldContext);
  if (!ctx) {
    throw new Error('useField must be used inside FieldProvider');
  }
  return ctx;
}
