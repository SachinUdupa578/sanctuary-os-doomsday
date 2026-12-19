import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  Building2,
  Flame,
  Play,
  Pause,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import { useSanctuary } from '../context/SanctuaryContext';
import { TacticalMap } from '../components/TacticalMap';
import {
  AssignmentStatusBadge,
  ModelStatusBadge,
  PriorityBadge,
  ShelterStatusBadge,
} from '../components/StatusBadge';

export const CommandOverviewPage: React.FC = () => {
  const { snapshot, health, loading, selectedZoneId, setSelectedZoneId } = useSanctuary();

  if (loading && !snapshot) {
    return (
      <div className="flex h-64 items-center justify-center rounded-panel border border-border bg-panel font-mono text-sm text-text-muted">
        Initializing S.H.I.E.L.D. Command Telemetry...
      </div>
    );
  }

  const zones = snapshot?.zones ?? [];
  const roads = snapshot?.roads ?? [];
  const shelters = snapshot?.shelters ?? [];
  const sosReports = snapshot?.sos_reports ?? [];
  const assignments = snapshot?.assignments ?? [];
  const events = snapshot?.recent_events ?? [];
  const sim = snapshot?.simulation;

  const modelA = sim?.model_a_status ?? health?.model_a_status ?? 'fallback';
  const modelB = sim?.model_b_status ?? health?.model_b_status ?? 'fallback';

  const activeSos = sosReports.filter((s) => s.status !== 'resolved' && s.status !== 'cancelled');
  const unroutableCount = sosReports.filter((s) => s.status === 'unroutable').length;
  const dangerousCount = zones.filter((z) => z.effective_status === 'dangerous').length;
  const blockedRoadsCount = roads.filter((r) => r.is_blocked).length;

  return (
    <div className="space-y-6">
      {/* Header & Model Health Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
            Command Overview — Metro Sector Alpha
          </h1>
          <p className="text-sm text-text-muted">
            Real-time multiverse incursion monitoring, evacuation routing, and shelter capacity telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ModelStatusBadge name="MODEL A (HAZARD)" status={modelA} />
          <ModelStatusBadge name="MODEL B (TRIAGE)" status={modelB} />
          <Link
            to="/chaos"
            className="inline-flex items-center gap-1.5 rounded-lg bg-lime px-3.5 py-1.5 font-heading text-sm font-bold uppercase tracking-wide text-bg hover:bg-lime/90 transition-colors"
          >
            <Flame className="h-4 w-4" />
            Chaos Controls
          </Link>
        </div>
      </div>

      {/* Fallback Alert if either model is degraded */}
      {(modelA === 'fallback' || modelB === 'fallback') && (
        <div className="flex items-center justify-between gap-3 rounded-panel border border-warning/60 bg-warning/10 px-4 py-3 text-sm text-warning">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-5 w-5 shrink-0" />
            <div>
              <strong className="font-heading uppercase tracking-wide">Model Fallback Active:</strong>{' '}
              Deterministic rule-based surrogate is handling{' '}
              {modelA === 'fallback' && modelB === 'fallback'
                ? 'Model A & Model B'
                : modelA === 'fallback'
                ? 'Model A (Zone Hazard)'
                : 'Model B (SOS Triage)'}
              . All SOS intake and routing remain operational.
            </div>
          </div>
          <Link to="/intelligence" className="font-mono text-xs underline hover:text-text">
            Inspect Metrics
          </Link>
        </div>
      )}

      {/* Top Operational Summary Strip (Compact, Non-Bloat) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-panel border border-border bg-panel p-4">
          <div className="flex items-center justify-between text-xs font-mono text-text-muted">
            <span>SIMULATION</span>
            {sim?.simulation_running ? (
              <Play className="h-4 w-4 text-safe" />
            ) : (
              <Pause className="h-4 w-4 text-text-subtle" />
            )}
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-text">
            TICK {sim?.simulation_tick ?? 0}
          </div>
          <div className="mt-1 text-xs text-text-subtle">
            {dangerousCount} dangerous zones · {blockedRoadsCount} blocked roads
          </div>
        </div>

        <div className="rounded-panel border border-border bg-panel p-4">
          <div className="flex items-center justify-between text-xs font-mono text-text-muted">
            <span>ACTIVE SOS QUEUE</span>
            <AlertOctagon className={`h-4 w-4 ${unroutableCount > 0 ? 'text-danger' : 'text-info'}`} />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-text">{activeSos.length}</div>
          <div className="mt-1 text-xs text-danger font-mono">
            {unroutableCount > 0 ? `${unroutableCount} UNROUTABLE` : 'All active SOS routed'}
          </div>
        </div>

        <div className="rounded-panel border border-border bg-panel p-4">
          <div className="flex items-center justify-between text-xs font-mono text-text-muted">
            <span>SHELTER CAPACITY</span>
            <Building2 className="h-4 w-4 text-safe" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-text">
            {shelters.reduce((acc, s) => acc + s.available_capacity, 0)}{' '}
            <span className="text-sm font-normal text-text-muted">avail</span>
          </div>
          <div className="mt-1 text-xs text-text-subtle">
            {shelters.reduce((acc, s) => acc + s.occupancy + s.reserved_capacity, 0)} /{' '}
            {shelters.reduce((acc, s) => acc + s.capacity, 0)} committed
          </div>
        </div>

        <div className="rounded-panel border border-border bg-panel p-4">
          <div className="flex items-center justify-between text-xs font-mono text-text-muted">
            <span>FIELD COMMS</span>
            <Radio className={`h-4 w-4 ${sim?.comms_blackout ? 'text-danger' : 'text-safe'}`} />
          </div>
          <div className={`mt-2 font-mono text-xl font-bold ${sim?.comms_blackout ? 'text-danger' : 'text-safe'}`}>
            {sim?.comms_blackout ? 'BLACKOUT' : 'NOMINAL'}
          </div>
          <div className="mt-1 text-xs text-text-subtle">
            {sim?.comms_blackout ? 'Mobile 503 active' : 'Web & Mobile synced'}
          </div>
        </div>
      </div>

      {/* Main Split: Interactive Mini-Map + Critical SOS & Events */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Interactive Tactical Mini-Map */}
        <div className="xl:col-span-8 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-bold uppercase tracking-wide text-text">
              Live Tactical Sector Map
            </h2>
            <Link
              to="/simulation"
              className="inline-flex items-center gap-1 font-mono text-xs text-lime hover:underline"
            >
              Open Full Simulation & Zone Controls <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <TacticalMap
            zones={zones}
            roads={roads}
            shelters={shelters}
            assignments={assignments}
            sosReports={sosReports}
            selectedZoneId={selectedZoneId}
            onSelectZone={setSelectedZoneId}
            compact
          />
        </div>

        {/* Right: Critical SOS Alerts + Shelter Pressure */}
        <div className="xl:col-span-4 space-y-5">
          {/* Critical SOS Queue */}
          <div className="rounded-panel border border-border bg-panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-heading text-base font-bold uppercase tracking-wide text-text">
                Priority SOS Alerts
              </h2>
              <Link to="/evacuation" className="font-mono text-xs text-lime hover:underline">
                Full Queue →
              </Link>
            </div>
            {activeSos.length === 0 ? (
              <div className="rounded border border-border/60 bg-bg-elevated p-4 text-center font-mono text-xs text-text-subtle">
                No active SOS reports.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[280px] overflow-y-auto pr-1">
                {activeSos.slice(0, 6).map((sos) => {
                  const asg = assignments.find((a) => a.sos_id === sos.id);
                  return (
                    <div
                      key={sos.id}
                      className={`rounded-lg border p-3 ${
                        sos.status === 'unroutable'
                          ? 'border-danger/60 bg-danger/10'
                          : 'border-border bg-bg-elevated'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <PriorityBadge priority={sos.effective_priority} />
                        <AssignmentStatusBadge status={sos.status} />
                      </div>
                      <div className="mt-2 flex items-center justify-between font-mono text-xs text-text">
                        <span>
                          {sos.id} · Zone <strong>{sos.zone_id}</strong> ({sos.group_size} ppl)
                        </span>
                        <span className="text-text-muted">
                          {asg?.shelter_id ? `→ ${asg.shelter_id}` : 'NO SHELTER'}
                        </span>
                      </div>
                      {sos.note && <p className="mt-1 truncate text-xs text-text-muted">{sos.note}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Shelter Capacity Pressure */}
          <div className="rounded-panel border border-border bg-panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-heading text-base font-bold uppercase tracking-wide text-text">
                Shelter Capacity Pressure
              </h2>
              <Link to="/shelters" className="font-mono text-xs text-lime hover:underline">
                Manage →
              </Link>
            </div>
            <div className="space-y-3">
              {shelters.map((sh) => {
                const usedPct = sh.capacity > 0 ? Math.min(100, Math.round(((sh.occupancy + sh.reserved_capacity) / sh.capacity) * 100)) : 100;
                return (
                  <div key={sh.id} className="rounded-lg border border-border bg-bg-elevated p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-text">
                        {sh.id} · {sh.name}
                      </span>
                      <ShelterStatusBadge status={sh.shelter_status} />
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-bg">
                      <div
                        className={`h-full transition-all ${
                          sh.over_capacity_commitment || sh.shelter_status === 'compromised'
                            ? 'bg-danger'
                            : sh.shelter_status === 'full'
                            ? 'bg-warning'
                            : 'bg-safe'
                        }`}
                        style={{ width: `${usedPct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex justify-between font-mono text-[11px] text-text-muted">
                      <span>
                        Occ {sh.occupancy} + Res {sh.reserved_capacity} / {sh.capacity}
                      </span>
                      <span className="text-text">{sh.available_capacity} free</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Command Event Stream */}
      <div className="rounded-panel border border-border bg-panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-lime" />
            <h2 className="font-heading text-base font-bold uppercase tracking-wide text-text">
              Recent Command Event Stream
            </h2>
          </div>
          <span className="font-mono text-xs text-text-subtle">{events.length} events</span>
        </div>
        {events.length === 0 ? (
          <div className="font-mono text-xs text-text-subtle">No events logged in current generation.</div>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {events.slice(0, 12).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start justify-between gap-3 rounded border border-border/50 bg-bg-elevated px-3 py-2 font-mono text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      ev.severity === 'critical'
                        ? 'bg-danger/20 text-danger'
                        : ev.severity === 'warning'
                        ? 'bg-warning/20 text-warning'
                        : 'bg-info/15 text-info'
                    }`}
                  >
                    {ev.severity}
                  </span>
                  <span className="text-text-subtle shrink-0">T{ev.simulation_tick}</span>
                  <span className="truncate text-text">{ev.message}</span>
                </div>
                <span className="shrink-0 text-[10px] text-text-subtle">
                  {ev.created_at ? new Date(ev.created_at).toLocaleTimeString() : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
