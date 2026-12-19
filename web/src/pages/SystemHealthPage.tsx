import React from 'react';
import { CheckCircle2, Database, HeartPulse, Radio, RefreshCw, WifiOff } from 'lucide-react';
import { getApiBaseUrl, getClientId } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';
import { ModelStatusBadge } from '../components/StatusBadge';

export const SystemHealthPage: React.FC = () => {
  const { health, snapshot, stateVersion, scenarioGeneration, connected, lastPollAt, refreshNow } = useSanctuary();

  const sim = snapshot?.simulation;
  const modelA = sim?.model_a_status ?? health?.model_a_status ?? 'fallback';
  const modelB = sim?.model_b_status ?? health?.model_b_status ?? 'fallback';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
            System Health & Model Diagnostics
          </h1>
          <p className="text-sm text-text-muted">
            Live backend readiness from <code>GET /api/health</code>, polling telemetry, and client identity.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshNow()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-lime px-4 py-2 font-heading text-sm font-bold uppercase tracking-wide text-bg hover:bg-lime/90"
        >
          <RefreshCw className="h-4 w-4" /> Probe Backend
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-panel border border-border bg-panel p-5 space-y-2">
          <div className="flex items-center justify-between font-mono text-xs text-text-muted">
            <span>API CONNECTION</span>
            {connected ? <Radio className="h-4 w-4 text-safe" /> : <WifiOff className="h-4 w-4 text-danger" />}
          </div>
          <div className={`font-mono text-xl font-bold ${connected ? 'text-safe' : 'text-danger'}`}>
            {connected ? 'CONNECTED' : 'UNREACHABLE'}
          </div>
          <div className="font-mono text-xs text-text-subtle break-all">URL: {getApiBaseUrl()}</div>
        </div>

        <div className="rounded-panel border border-border bg-panel p-5 space-y-2">
          <div className="flex items-center justify-between font-mono text-xs text-text-muted">
            <span>SQLITE DATABASE</span>
            <Database className="h-4 w-4 text-info" />
          </div>
          <div className="flex items-center gap-2 font-mono text-xl font-bold text-text">
            <CheckCircle2 className={`h-5 w-5 ${health?.database === 'ok' ? 'text-safe' : 'text-warning'}`} />
            {health?.database?.toUpperCase() ?? 'UNKNOWN'}
          </div>
          <div className="font-mono text-xs text-text-subtle">
            state_version: {stateVersion} · scenario_generation: {scenarioGeneration}
          </div>
        </div>

        <div className="rounded-panel border border-border bg-panel p-5 space-y-2">
          <div className="flex items-center justify-between font-mono text-xs text-text-muted">
            <span>SIMULATION SCHEDULER</span>
            <HeartPulse className="h-4 w-4 text-lime" />
          </div>
          <div className="font-mono text-xl font-bold text-text">
            {sim?.simulation_running ? 'RUNNING' : 'PAUSED'}
          </div>
          <div className="font-mono text-xs text-text-subtle">
            tick: {sim?.simulation_tick ?? 0} · interval: {sim?.tick_interval_ms ?? 5000}ms
          </div>
        </div>
      </div>

      <div className="rounded-panel border border-border bg-panel p-5 space-y-4">
        <h2 className="font-heading text-lg font-bold uppercase text-text">Model & Client Telemetry</h2>
        <div className="flex flex-wrap gap-3">
          <ModelStatusBadge name="MODEL A (ZONE RISK)" status={modelA} />
          <ModelStatusBadge name="MODEL B (SOS TRIAGE)" status={modelB} />
        </div>
        <div className="grid grid-cols-1 gap-3 pt-2 font-mono text-xs sm:grid-cols-2">
          <div className="rounded border border-border bg-bg-elevated p-3">
            <div className="text-[10px] text-text-subtle">LAST SUCCESSFUL POLL</div>
            <div className="mt-1 text-text">{lastPollAt ? new Date(lastPollAt).toLocaleString() : 'Never'}</div>
          </div>
          <div className="rounded border border-border bg-bg-elevated p-3">
            <div className="text-[10px] text-text-subtle">PERSISTENT WEB CLIENT ID</div>
            <div className="mt-1 text-lime">{getClientId()}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
