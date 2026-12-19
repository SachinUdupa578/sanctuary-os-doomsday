import React, { useEffect, useState } from 'react';
import { Eye, Pause, Play, ShieldAlert, StepForward, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';
import { TacticalMap } from '../components/TacticalMap';
import { ZoneStatusBadge } from '../components/StatusBadge';
import type { SimulationHistoryRow, ZoneStatus } from '../types/api';

export const WorldSimulationPage: React.FC = () => {
  const { snapshot, stateVersion, scenarioGeneration, selectedZoneId, setSelectedZoneId, runMutation } =
    useSanctuary();

  const sim = snapshot?.simulation;
  const zones = snapshot?.zones ?? [];
  const roads = snapshot?.roads ?? [];
  const shelters = snapshot?.shelters ?? [];
  const assignments = snapshot?.assignments ?? [];
  const sosReports = snapshot?.sos_reports ?? [];

  const [tickIntervalMs, setTickIntervalMs] = useState<number>(sim?.tick_interval_ms ?? 5000);
  const [showPredictive, setShowPredictive] = useState<boolean>(true);
  const [history, setHistory] = useState<SimulationHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Zone override form state
  const [overrideStatus, setOverrideStatus] = useState<ZoneStatus>('dangerous');
  const [overrideReason, setOverrideReason] = useState<string>('Coordinator verified hazard');

  useEffect(() => {
    if (sim?.tick_interval_ms) {
      setTickIntervalMs(sim.tick_interval_ms);
    }
  }, [sim?.tick_interval_ms]);

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await api.getSimulationHistory(100);
      setHistory(res.data || []);
    } catch {
      // handled gracefully
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [stateVersion]);

  const selectedZone = zones.find((z) => z.id === selectedZoneId) ?? zones[0] ?? null;

  const handleControl = async (action: 'start' | 'pause') => {
    setBusyAction(action);
    const clamped = Math.max(1000, Math.min(60000, Number(tickIntervalMs) || 5000));
    await runMutation(
      () => api.controlSimulation(action, clamped, stateVersion, scenarioGeneration),
      `Simulation ${action === 'start' ? 'started' : 'paused'} (${clamped}ms).`,
    );
    setBusyAction(null);
  };

  const handleStep = async () => {
    setBusyAction('step');
    await runMutation(
      () => api.stepSimulation(stateVersion, scenarioGeneration),
      'Advanced simulation by 1 tick.',
    );
    setBusyAction(null);
  };

  const handleZoneOverride = async (status: ZoneStatus | null) => {
    if (!selectedZone) return;
    setBusyAction('override');
    await runMutation(
      () =>
        api.overrideZone(
          selectedZone.id,
          status,
          status ? overrideReason : 'Override cleared by coordinator',
          stateVersion,
          scenarioGeneration,
        ),
      status ? `Zone ${selectedZone.id} overridden to ${status.toUpperCase()}.` : `Cleared override on ${selectedZone.id}.`,
    );
    setBusyAction(null);
  };

  return (
    <div className="space-y-6">
      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-panel border border-border bg-panel p-4">
        <div>
          <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
            World Simulation & Interactive Multiverse Map
          </h1>
          <p className="text-xs text-text-muted">
            Click any zone node (`Z1`–`Z10`) to inspect raw physical hazard vs. coordinator override and Model A forecast.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowPredictive((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition-colors ${
              showPredictive
                ? 'border-info/60 bg-info/15 text-info'
                : 'border-border bg-bg-elevated text-text-muted hover:text-text'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            Predictive Overlay: {showPredictive ? 'ON' : 'OFF'}
          </button>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-bg-elevated px-2.5 py-1.5">
            <label htmlFor="tick-interval" className="font-mono text-[11px] text-text-muted">
              INTERVAL (ms)
            </label>
            <input
              id="tick-interval"
              type="number"
              min={1000}
              max={60000}
              step={500}
              value={tickIntervalMs}
              onChange={(e) => setTickIntervalMs(Number(e.target.value))}
              className="w-20 rounded border border-border bg-bg px-2 py-0.5 font-mono text-xs text-text focus:border-lime focus:outline-none"
            />
          </div>

          {sim?.simulation_running ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleControl('pause')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-warning/60 bg-warning/15 px-3.5 py-2 font-heading text-sm font-bold uppercase tracking-wide text-warning hover:bg-warning/25 disabled:opacity-50"
            >
              <Pause className="h-4 w-4" />
              Pause
            </button>
          ) : (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleControl('start')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lime px-3.5 py-2 font-heading text-sm font-bold uppercase tracking-wide text-bg hover:bg-lime/90 disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              Start Sim
            </button>
          )}

          <button
            type="button"
            disabled={Boolean(sim?.simulation_running) || busyAction !== null}
            onClick={() => void handleStep()}
            title={sim?.simulation_running ? 'Pause simulation to step manually' : 'Advance 1 tick'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel-raised px-3.5 py-2 font-heading text-sm font-bold uppercase tracking-wide text-text hover:border-lime/50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <StepForward className="h-4 w-4 text-lime" />
            Step +1 Tick
          </button>
        </div>
      </div>

      {/* Hero 1000x640 Map + Zone Inspector Drawer */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <TacticalMap
            zones={zones}
            roads={roads}
            shelters={shelters}
            assignments={assignments}
            sosReports={sosReports}
            selectedZoneId={selectedZone?.id ?? null}
            onSelectZone={setSelectedZoneId}
            showPredictiveOverlay={showPredictive}
          />
        </div>

        {/* Zone Inspector Drawer */}
        <div className="xl:col-span-4 rounded-panel border border-border bg-panel p-5 space-y-4">
          {selectedZone ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                <div>
                  <div className="font-mono text-xs text-lime">ZONE INSPECTOR · {selectedZone.id}</div>
                  <h2 className="font-heading text-xl font-bold uppercase text-text">{selectedZone.name}</h2>
                  <div className="font-mono text-[11px] text-text-subtle">
                    Coords: ({selectedZone.x}, {selectedZone.y}) · Pop: {selectedZone.population}
                  </div>
                </div>
                <ZoneStatusBadge status={selectedZone.effective_status} />
              </div>

              {/* Distinct Status Fields (never conflated!) */}
              <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                <div className="rounded border border-border bg-bg-elevated p-2.5">
                  <div className="text-[10px] text-text-subtle">current_status (raw)</div>
                  <div className="mt-1 font-bold uppercase text-text">{selectedZone.current_status}</div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-2.5">
                  <div className="text-[10px] text-text-subtle">override_status</div>
                  <div className="mt-1 font-bold uppercase text-warning">
                    {selectedZone.override_status ?? 'null'}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-2.5">
                  <div className="text-[10px] text-text-subtle">effective_status</div>
                  <div className="mt-1 font-bold uppercase text-lime">{selectedZone.effective_status}</div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-2.5">
                  <div className="text-[10px] text-text-subtle">predicted_next_status</div>
                  <div className="mt-1 font-bold uppercase text-info">{selectedZone.predicted_next_status}</div>
                </div>
              </div>

              {/* Raw Physical Features */}
              <div className="space-y-2 rounded border border-border bg-bg-elevated p-3 font-mono text-xs">
                <div className="flex justify-between">
                  <span className="text-text-muted">hazard_intensity</span>
                  <span className="font-bold text-text">{selectedZone.hazard_intensity.toFixed(3)}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-bg">
                  <div
                    className={`h-full ${
                      selectedZone.hazard_intensity >= 0.65
                        ? 'bg-danger'
                        : selectedZone.hazard_intensity >= 0.35
                        ? 'bg-warning'
                        : 'bg-safe'
                    }`}
                    style={{ width: `${Math.min(100, selectedZone.hazard_intensity * 100)}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 text-[11px] text-text-muted">
                  <div>source: {selectedZone.source_intensity.toFixed(2)}</div>
                  <div>mitigation: {selectedZone.mitigation_level.toFixed(2)}</div>
                  <div>extra_hazard: {selectedZone.extra_hazard_intensity.toFixed(2)}</div>
                  <div>stability: {selectedZone.structural_stability.toFixed(2)}</div>
                </div>
              </div>

              {/* Model A Probabilities */}
              <div className="space-y-1.5 rounded border border-border bg-bg-elevated p-3 font-mono text-xs">
                <div className="flex justify-between text-[11px] text-text-muted">
                  <span>MODEL A PROBABILITIES</span>
                  <span>conf: {(selectedZone.risk_confidence * 100).toFixed(1)}%</span>
                </div>
                <div className="flex justify-between text-safe">
                  <span>p_safe</span>
                  <span>{(selectedZone.p_safe * 100).toFixed(1)}%</span>
                </div>
                <div className="flex justify-between text-warning">
                  <span>p_warning</span>
                  <span>{(selectedZone.p_warning * 100).toFixed(1)}%</span>
                </div>
                <div className="flex justify-between text-danger">
                  <span>p_dangerous</span>
                  <span>{(selectedZone.p_dangerous * 100).toFixed(1)}%</span>
                </div>
              </div>

              {/* Manual Zone Override Control */}
              <div className="space-y-2.5 border-t border-border pt-3">
                <div className="flex items-center gap-1.5 font-heading text-sm font-bold uppercase text-text">
                  <ShieldAlert className="h-4 w-4 text-warning" />
                  Manual Zone Override
                </div>
                <div className="flex gap-2">
                  <select
                    value={overrideStatus}
                    onChange={(e) => setOverrideStatus(e.target.value as ZoneStatus)}
                    className="flex-1 rounded-lg border border-border bg-bg px-2.5 py-1.5 font-mono text-xs text-text focus:border-lime focus:outline-none"
                  >
                    <option value="safe">safe</option>
                    <option value="warning">warning</option>
                    <option value="dangerous">dangerous</option>
                  </select>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleZoneOverride(overrideStatus)}
                    className="rounded-lg bg-warning px-3 py-1.5 font-mono text-xs font-bold text-bg hover:bg-warning/90 disabled:opacity-50"
                  >
                    Apply
                  </button>
                </div>
                <input
                  type="text"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Override reason..."
                  className="w-full rounded-lg border border-border bg-bg px-2.5 py-1.5 text-xs text-text focus:border-lime focus:outline-none"
                />
                {selectedZone.override_status && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleZoneOverride(null)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-bg-elevated px-3 py-1.5 font-mono text-xs text-text-muted hover:border-lime/50 hover:text-text"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Clear Override (Restore Raw Status)
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="text-sm text-text-muted">Select a zone on the map to inspect.</div>
          )}
        </div>
      </div>

      {/* Simulation History: Predicted vs Actual */}
      <div className="rounded-panel border border-border bg-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-heading text-lg font-bold uppercase tracking-wide text-text">
            Simulation History — Predicted vs. Actual Next Status
          </h2>
          <span className="font-mono text-xs text-text-subtle">
            {historyLoading ? 'Loading...' : `${history.length} records (gen ${scenarioGeneration})`}
          </span>
        </div>

        {history.length === 0 ? (
          <div className="rounded border border-border/60 bg-bg-elevated p-4 text-center font-mono text-xs text-text-subtle">
            No simulation ticks recorded yet. Use "Step +1 Tick" or "Start Sim" to generate history.
          </div>
        ) : (
          <div className="max-h-72 overflow-x-auto overflow-y-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="sticky top-0 bg-bg-elevated text-text-muted border-b border-border">
                <tr>
                  <th className="px-3 py-2">Tick</th>
                  <th className="px-3 py-2">Zone</th>
                  <th className="px-3 py-2">Hazard Δ</th>
                  <th className="px-3 py-2">Predicted</th>
                  <th className="px-3 py-2">Actual</th>
                  <th className="px-3 py-2">Match</th>
                  <th className="px-3 py-2">Model</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {history.slice(0, 50).map((row, idx) => {
                  const match = row.predicted_next_status === row.actual_next_status;
                  return (
                    <tr key={`${row.to_tick}-${row.zone_id}-${idx}`} className="hover:bg-bg-elevated/60">
                      <td className="px-3 py-2 text-text-muted">
                        {row.from_tick}→{row.to_tick}
                      </td>
                      <td className="px-3 py-2 font-bold text-text">{row.zone_id}</td>
                      <td className="px-3 py-2 text-text-muted">
                        {row.hazard_before.toFixed(2)} → {row.hazard_after.toFixed(2)}
                      </td>
                      <td className="px-3 py-2">
                        <ZoneStatusBadge status={row.predicted_next_status} compact />
                      </td>
                      <td className="px-3 py-2">
                        <ZoneStatusBadge status={row.actual_next_status} compact />
                      </td>
                      <td className="px-3 py-2">
                        <span className={match ? 'text-safe font-bold' : 'text-warning font-bold'}>
                          {match ? 'MATCH' : 'DIFF'}
                        </span>
                      </td>
                      <td className="px-3 py-2 uppercase text-text-subtle">{row.model_status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
