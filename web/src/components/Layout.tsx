import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  Building2,
  Flame,
  HeartPulse,
  LayoutDashboard,
  Package,
  Play,
  Pause,
  Radio,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';

const NAV_ITEMS = [
  { to: '/', label: 'Command Overview', icon: LayoutDashboard },
  { to: '/simulation', label: 'World Simulation', icon: Activity },
  { to: '/intelligence', label: 'Predictive Intel', icon: BrainCircuit },
  { to: '/evacuation', label: 'Evacuation & SOS', icon: RouteIcon },
  { to: '/shelters', label: 'Shelter Ops', icon: Building2 },
  { to: '/resources', label: 'Resource Alloc', icon: Package },
  { to: '/chaos', label: 'Crisis / Chaos', icon: Flame },
  { to: '/health', label: 'System Health', icon: HeartPulse },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    snapshot,
    stateVersion,
    scenarioGeneration,
    health,
    connected,
    errorBanner,
    clearError,
    runMutation,
    refreshNow,
    toast,
    clearToast,
  } = useSanctuary();

  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const sim = snapshot?.simulation;
  const isRunning = sim?.simulation_running ?? health?.simulation_running ?? false;
  const isBlackout = sim?.comms_blackout ?? false;
  const modelAFallback = (sim?.model_a_status ?? health?.model_a_status) === 'fallback';
  const modelBFallback = (sim?.model_b_status ?? health?.model_b_status) === 'fallback';

  const handleReset = async () => {
    setResetting(true);
    await runMutation(
      () => api.demoReset(stateVersion, scenarioGeneration),
      'World reset to Metro Sector Alpha baseline.',
    );
    setResetting(false);
    setConfirmReset(false);
  };

  return (
    <div className="flex min-h-screen bg-bg text-text">
      {/* Left Navigation Sidebar (228px) */}
      <aside className="fixed inset-y-0 left-0 z-30 flex w-[228px] flex-col border-r border-border bg-bg-elevated">
        <div className="flex h-16 items-center gap-3 border-b border-border px-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-lime/50 bg-lime/10 shadow-[0_0_16px_rgba(199,255,0,0.2)]">
            <ShieldAlert className="h-5 w-5 text-lime" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-xl tracking-wider text-text leading-none">SANCTUARY OS</div>
            <div className="font-mono text-[10px] tracking-widest text-lime uppercase mt-0.5">S.H.I.E.L.D. CMD</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-panel-raised text-lime border border-lime/40 shadow-[0_0_12px_rgba(199,255,0,0.08)]'
                      : 'text-text-muted hover:bg-panel hover:text-text border border-transparent'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-border p-3 text-[11px] font-mono text-text-subtle">
          <div className="flex items-center justify-between">
            <span>CONTRACT</span>
            <span className="text-text-muted">v1.0.2</span>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span>POLLING</span>
            <span className={connected ? 'text-safe' : 'text-danger'}>
              {connected ? '2000ms OK' : 'OFFLINE'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col pl-[228px]">
        {/* Top Status Bar (64px) */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border bg-bg-elevated/95 px-6 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-heading text-sm font-bold uppercase tracking-wider text-text-muted">
              OPERATION: DOOMSDAY
            </span>
            <div className="h-4 w-px bg-border" />

            {/* Canonical Telemetry Counters */}
            <div className="flex items-center gap-2 font-mono text-xs">
              <span className="rounded border border-border bg-panel px-2 py-1 text-text-muted">
                state_version: <strong className="text-text">{stateVersion}</strong>
              </span>
              <span className="rounded border border-border bg-panel px-2 py-1 text-text-muted">
                scenario_generation: <strong className="text-lime">{scenarioGeneration}</strong>
              </span>
              <span className="rounded border border-border bg-panel px-2 py-1 text-text-muted">
                simulation_tick: <strong className="text-info">{sim?.simulation_tick ?? 0}</strong>
              </span>
            </div>

            {/* Live Status Badges */}
            {isRunning ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-safe/40 bg-safe/15 px-2.5 py-1 font-mono text-xs font-bold text-safe">
                <Play className="h-3 w-3 fill-current" /> LIVE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded border border-border bg-panel px-2.5 py-1 font-mono text-xs font-semibold text-text-muted">
                <Pause className="h-3 w-3" /> PAUSED
              </span>
            )}

            {isBlackout && (
              <span className="inline-flex items-center gap-1.5 rounded border border-danger/60 bg-danger/20 px-2.5 py-1 font-mono text-xs font-bold text-danger animate-pulse">
                <WifiOff className="h-3.5 w-3.5" /> MOBILE BLACKOUT
              </span>
            )}

            {(modelAFallback || modelBFallback) && (
              <span className="inline-flex items-center gap-1.5 rounded border border-warning/60 bg-warning/15 px-2.5 py-1 font-mono text-xs font-bold text-warning">
                <AlertTriangle className="h-3.5 w-3.5" /> MODEL FALLBACK
              </span>
            )}

            {!connected && (
              <span className="inline-flex items-center gap-1.5 rounded border border-danger/60 bg-danger/20 px-2.5 py-1 font-mono text-xs font-bold text-danger">
                <Radio className="h-3.5 w-3.5" /> DISCONNECTED
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshNow()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-xs font-medium text-text-muted hover:border-lime/50 hover:text-text transition-colors"
              title="Force Refresh State"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/20 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Demo Reset
              </button>
            ) : (
              <div className="flex items-center gap-1.5 rounded-lg border border-danger bg-danger/15 px-2 py-1">
                <span className="font-mono text-[11px] text-danger">Reset world?</span>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void handleReset()}
                  className="rounded bg-danger px-2 py-0.5 font-mono text-[11px] font-bold text-white hover:bg-danger/90 disabled:opacity-50"
                >
                  {resetting ? '...' : 'CONFIRM'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px] text-text-muted hover:text-text"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Inline Error Banner */}
        {errorBanner && (
          <div className="mx-6 mt-4 flex items-center justify-between gap-3 rounded-panel border border-danger/60 bg-danger/15 px-4 py-2.5 text-sm text-danger">
            <div className="flex items-center gap-2 font-mono text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="rounded p-1 hover:bg-danger/20"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-panel border border-border bg-bg-elevated px-4 py-3 shadow-2xl">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                toast.type === 'error' ? 'bg-danger' : toast.type === 'info' ? 'bg-info' : 'bg-safe'
              }`}
            />
            <span className="font-mono text-xs text-text">{toast.message}</span>
            <button type="button" onClick={clearToast} className="text-text-subtle hover:text-text">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
};
