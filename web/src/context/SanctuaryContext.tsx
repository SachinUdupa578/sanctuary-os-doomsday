import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, SanctuaryApiError } from '../api/client';
import type { HealthData, StateSnapshotData } from '../types/api';

interface SanctuaryContextValue {
  snapshot: StateSnapshotData | null;
  stateVersion: number;
  scenarioGeneration: number;
  health: HealthData | null;
  loading: boolean;
  connected: boolean;
  lastPollAt: string | null;
  errorBanner: string | null;
  clearError: () => void;
  setErrorBanner: (msg: string | null) => void;
  selectedZoneId: string | null;
  setSelectedZoneId: (id: string | null) => void;
  refreshNow: () => Promise<void>;
  runMutation: <T>(fn: () => Promise<T>, onSuccessMsg?: string) => Promise<T | null>;
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;
  clearToast: () => void;
}

const SanctuaryContext = createContext<SanctuaryContextValue | undefined>(undefined);

export const SanctuaryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [snapshot, setSnapshot] = useState<StateSnapshotData | null>(null);
  const [stateVersion, setStateVersion] = useState<number>(0);
  const [scenarioGeneration, setScenarioGeneration] = useState<number>(1);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [connected, setConnected] = useState<boolean>(false);
  const [lastPollAt, setLastPollAt] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>('Z6');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const versionRef = useRef<number>(0);
  const pollingInFlight = useRef<boolean>(false);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  }, []);

  const pollOnce = useCallback(async (forceFull = false) => {
    if (pollingInFlight.current && !forceFull) return;
    pollingInFlight.current = true;
    try {
      const since = forceFull || versionRef.current === 0 ? undefined : versionRef.current;
      const res = await api.pollState(since);
      setConnected(true);
      setLastPollAt(new Date().toISOString());
      setErrorBanner((prev) => (prev && prev.includes('Backend unreachable') ? null : prev));

      if (res.changed && res.data) {
        setSnapshot(res.data);
        setStateVersion(res.state_version);
        setScenarioGeneration(res.scenario_generation);
        versionRef.current = res.state_version;
      } else {
        setStateVersion(res.state_version);
        setScenarioGeneration(res.scenario_generation);
        versionRef.current = res.state_version;
      }
    } catch (err) {
      setConnected(false);
      if (err instanceof SanctuaryApiError) {
        setErrorBanner(`[${err.code}] ${err.message}`);
      } else {
        setErrorBanner('Backend unreachable — retaining last known snapshot.');
      }
    } finally {
      setLoading(false);
      pollingInFlight.current = false;
    }
  }, []);

  const pollHealth = useCallback(async () => {
    try {
      const res = await api.getHealth();
      setHealth(res.data);
    } catch {
      // Handled by main poll banner
    }
  }, []);

  useEffect(() => {
    void pollOnce(true);
    void pollHealth();
    const stateTimer = setInterval(() => {
      void pollOnce(false);
    }, 2000);
    const healthTimer = setInterval(() => {
      void pollHealth();
    }, 6000);
    return () => {
      clearInterval(stateTimer);
      clearInterval(healthTimer);
    };
  }, [pollOnce, pollHealth]);

  const refreshNow = useCallback(async () => {
    await Promise.all([pollOnce(true), pollHealth()]);
  }, [pollOnce, pollHealth]);

  const runMutation = useCallback(
    async <T,>(fn: () => Promise<T>, onSuccessMsg?: string): Promise<T | null> => {
      try {
        const result = await fn();
        setErrorBanner(null);
        await refreshNow();
        if (onSuccessMsg) {
          showToast(onSuccessMsg, 'success');
        }
        return result;
      } catch (err) {
        if (err instanceof SanctuaryApiError) {
          const detailStr =
            err.code === 'STATE_CONFLICT'
              ? ' (State changed on server — refreshed snapshot, please retry.)'
              : '';
          setErrorBanner(`[${err.code}] ${err.message}${detailStr}`);
          showToast(`${err.code}: ${err.message}`, 'error');
          if (err.code === 'STATE_CONFLICT' || err.code === 'STALE_GENERATION') {
            await refreshNow();
          }
        } else {
          const msg = err instanceof Error ? err.message : 'Operation failed';
          setErrorBanner(msg);
          showToast(msg, 'error');
        }
        return null;
      }
    },
    [refreshNow, showToast],
  );

  return (
    <SanctuaryContext.Provider
      value={{
        snapshot,
        stateVersion,
        scenarioGeneration,
        health,
        loading,
        connected,
        lastPollAt,
        errorBanner,
        clearError: () => setErrorBanner(null),
        setErrorBanner,
        selectedZoneId,
        setSelectedZoneId,
        refreshNow,
        runMutation,
        toast,
        clearToast: () => setToast(null),
      }}
    >
      {children}
    </SanctuaryContext.Provider>
  );
};

export function useSanctuary(): SanctuaryContextValue {
  const ctx = useContext(SanctuaryContext);
  if (!ctx) {
    throw new Error('useSanctuary must be used inside SanctuaryProvider');
  }
  return ctx;
}
