import React, { useState } from 'react';
import { AlertOctagon, Building2, Minus, Plus } from 'lucide-react';
import { api } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';
import { ShelterStatusBadge } from '../components/StatusBadge';

export const ShelterOpsPage: React.FC = () => {
  const { snapshot, stateVersion, scenarioGeneration, runMutation } = useSanctuary();
  const shelters = snapshot?.shelters ?? [];

  const [deltas, setDeltas] = useState<Record<string, number>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleOccupancyUpdate = async (shelterId: string, delta: number) => {
    if (delta === 0) return;
    setBusyId(shelterId);
    const reason = reasons[shelterId] || 'Manual coordinator headcount correction';
    await runMutation(
      () => api.updateShelterOccupancy(shelterId, delta, reason, stateVersion, scenarioGeneration),
      `Shelter ${shelterId} occupancy adjusted by ${delta > 0 ? `+${delta}` : delta}.`,
    );
    setBusyId(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
          Shelter Management (`SH1`–`SH3`)
        </h1>
        <p className="text-sm text-text-muted">
          <code>reserved_capacity</code> and <code>available_capacity</code> are derived from active{' '}
          <code>assigned</code> / <code>en_route</code> assignments and never edited independently.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {shelters.map((sh) => {
          const delta = deltas[sh.id] ?? 1;
          const totalCommitted = sh.occupancy + sh.reserved_capacity;
          const pct = sh.capacity > 0 ? Math.min(100, Math.round((totalCommitted / sh.capacity) * 100)) : 100;

          return (
            <div
              key={sh.id}
              className={`rounded-panel border p-5 space-y-4 ${
                sh.over_capacity_commitment || sh.shelter_status === 'compromised'
                  ? 'border-danger/70 bg-panel'
                  : 'border-border bg-panel'
              }`}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                <div>
                  <div className="flex items-center gap-1.5 font-mono text-xs text-lime">
                    <Building2 className="h-3.5 w-3.5" />
                    {sh.id} · ZONE {sh.zone_id}
                  </div>
                  <h2 className="font-heading text-xl font-bold uppercase text-text">{sh.name}</h2>
                </div>
                <ShelterStatusBadge status={sh.shelter_status} />
              </div>

              {/* Bold Red Warning Banner if over_capacity_commitment */}
              {sh.over_capacity_commitment && (
                <div className="flex items-center gap-2 rounded border border-danger bg-danger/20 px-3 py-2 font-mono text-xs font-bold text-danger">
                  <AlertOctagon className="h-4 w-4 shrink-0" />
                  OVER-CAPACITY COMMITMENT ({totalCommitted} / {sh.capacity}) — NEW ADMISSIONS BLOCKED
                </div>
              )}

              {/* Capacity Breakdown */}
              <div className="space-y-2 rounded-lg border border-border bg-bg-elevated p-3 font-mono text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-text-subtle">capacity:</span>{' '}
                    <strong className="text-text">{sh.capacity}</strong>
                  </div>
                  <div>
                    <span className="text-text-subtle">occupancy:</span>{' '}
                    <strong className="text-text">{sh.occupancy}</strong>
                  </div>
                  <div>
                    <span className="text-text-subtle">reserved_capacity:</span>{' '}
                    <strong className="text-info">{sh.reserved_capacity}</strong>
                  </div>
                  <div>
                    <span className="text-text-subtle">available_capacity:</span>{' '}
                    <strong className="text-safe">{sh.available_capacity}</strong>
                  </div>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-bg">
                  <div
                    className={`h-full transition-all ${
                      sh.over_capacity_commitment || sh.shelter_status === 'compromised'
                        ? 'bg-danger'
                        : sh.shelter_status === 'full'
                        ? 'bg-warning'
                        : 'bg-safe'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-text-subtle">
                  <span>operational_status: {sh.operational_status}</span>
                  <span>{pct}% committed</span>
                </div>
              </div>

              {/* Live Stock Bars */}
              <div className="space-y-2.5 rounded-lg border border-border bg-bg-elevated p-3 font-mono text-xs">
                <div className="text-[11px] font-bold uppercase text-text-muted">Resource Stocks</div>
                {[
                  { key: 'food', label: 'Food Stock', val: sh.food_stock, short: sh.shortage?.food },
                  { key: 'energy', label: 'Energy Stock', val: sh.energy_stock, short: sh.shortage?.energy },
                  { key: 'medical', label: 'Medical Stock', val: sh.medical_stock, short: sh.shortage?.medical },
                ].map((res) => (
                  <div key={res.key} className="space-y-1">
                    <div className="flex justify-between">
                      <span className={res.short ? 'text-warning font-bold' : 'text-text-muted'}>
                        {res.label} {res.short ? '(SHORTAGE)' : ''}
                      </span>
                      <span className="font-bold text-text">{res.val}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg">
                      <div
                        className={`h-full ${res.short || res.val < 20 ? 'bg-warning' : 'bg-safe'}`}
                        style={{ width: `${Math.min(100, (res.val / 150) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Manual Occupancy Delta Correction */}
              <div className="space-y-2 border-t border-border pt-3 font-mono text-xs">
                <div className="text-[11px] font-bold uppercase text-text-muted">
                  Manual Occupancy Delta Correction
                </div>
                <input
                  type="text"
                  value={reasons[sh.id] ?? ''}
                  onChange={(e) => setReasons((prev) => ({ ...prev, [sh.id]: e.target.value }))}
                  placeholder="Reason (e.g. Manual headcount correction)"
                  className="w-full rounded border border-border bg-bg px-2.5 py-1.5 text-text focus:border-lime focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={delta}
                    onChange={(e) => setDeltas((prev) => ({ ...prev, [sh.id]: Number(e.target.value) }))}
                    className="w-20 rounded border border-border bg-bg px-2.5 py-1.5 text-text"
                  />
                  <button
                    type="button"
                    disabled={busyId === sh.id}
                    onClick={() => void handleOccupancyUpdate(sh.id, Math.abs(delta || 1))}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-safe/50 bg-safe/15 py-1.5 font-bold text-safe hover:bg-safe/25 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                  <button
                    type="button"
                    disabled={busyId === sh.id}
                    onClick={() => void handleOccupancyUpdate(sh.id, -Math.abs(delta || 1))}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-warning/50 bg-warning/15 py-1.5 font-bold text-warning hover:bg-warning/25 disabled:opacity-50"
                  >
                    <Minus className="h-3.5 w-3.5" /> Subtract
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
