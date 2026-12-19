import React, { useState } from 'react';
import { CheckCircle2, Package, Scale, Sparkles } from 'lucide-react';
import { api, SanctuaryApiError } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';
import type { ResourceAllocationData } from '../types/api';

export const ResourceAllocationPage: React.FC = () => {
  const { snapshot, runMutation, setErrorBanner } = useSanctuary();
  const depots = snapshot?.depots ?? [];
  const shelters = snapshot?.shelters ?? [];

  const [preview, setPreview] = useState<{
    data: ResourceAllocationData;
    state_version: number;
    scenario_generation: number;
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);

  const handlePreview = async () => {
    setLoadingPreview(true);
    try {
      const res = await api.previewResourceAllocation();
      setPreview({
        data: res.data,
        state_version: res.state_version,
        scenario_generation: res.scenario_generation,
      });
      setErrorBanner(null);
    } catch (err) {
      if (err instanceof SanctuaryApiError) {
        setErrorBanner(`[${err.code}] ${err.message}`);
      } else {
        setErrorBanner('Failed to preview resource allocation.');
      }
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    setCommitting(true);
    const res = await runMutation(
      () => api.commitResourceAllocation(preview.state_version, preview.scenario_generation),
      'Resource allocation committed atomically from Central Depot.',
    );
    if (res) {
      setPreview(null);
    }
    setCommitting(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
            Resource Allocation & Fairness Engine
          </h1>
          <p className="text-sm text-text-muted">
            Two-step Preview & Commit workflow from Central Relief Depot (<code>D1</code>) using risk-weighted fair
            allocation.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={loadingPreview}
            onClick={() => void handlePreview()}
            className="inline-flex items-center gap-2 rounded-lg border border-lime/60 bg-lime/15 px-4 py-2 font-heading text-sm font-bold uppercase tracking-wide text-lime hover:bg-lime/25 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loadingPreview ? 'Computing Plan...' : '1. Preview Fair Allocation'}
          </button>

          <button
            type="button"
            disabled={!preview || committing}
            onClick={() => void handleCommit()}
            className="inline-flex items-center gap-2 rounded-lg bg-lime px-4 py-2 font-heading text-sm font-bold uppercase tracking-wide text-bg hover:bg-lime/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCircle2 className="h-4 w-4" />
            {committing ? 'Committing...' : '2. Commit Allocation'}
          </button>
        </div>
      </div>

      {/* Central Depot Inventory */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {depots.map((d) => (
          <React.Fragment key={d.id}>
            <div className="rounded-panel border border-border bg-panel p-4">
              <div className="flex items-center justify-between font-mono text-xs text-text-muted">
                <span>{d.id} · FOOD STOCK</span>
                <Package className="h-4 w-4 text-safe" />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold text-text">{d.food_stock}</div>
              <div className="mt-1 text-xs text-text-subtle">{d.name}</div>
            </div>
            <div className="rounded-panel border border-border bg-panel p-4">
              <div className="flex items-center justify-between font-mono text-xs text-text-muted">
                <span>{d.id} · ENERGY STOCK</span>
                <Package className="h-4 w-4 text-warning" />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold text-text">{d.energy_stock}</div>
              <div className="mt-1 text-xs text-text-subtle">{d.name}</div>
            </div>
            <div className="rounded-panel border border-border bg-panel p-4">
              <div className="flex items-center justify-between font-mono text-xs text-text-muted">
                <span>{d.id} · MEDICAL STOCK</span>
                <Package className="h-4 w-4 text-info" />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold text-text">{d.medical_stock}</div>
              <div className="mt-1 text-xs text-text-subtle">{d.name}</div>
            </div>
          </React.Fragment>
        ))}
      </div>

      {/* Preview Results */}
      {preview ? (
        <div className="space-y-5 rounded-panel border border-lime/50 bg-panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <span className="font-mono text-xs text-lime">READ-ONLY ALLOCATION PREVIEW</span>
              <h2 className="font-heading text-xl font-bold uppercase text-text">
                Proposed Integer Transfers (Observed state_version: {preview.state_version})
              </h2>
            </div>
            <span className="rounded border border-border bg-bg-elevated px-2.5 py-1 font-mono text-xs text-text-muted">
              committed: {String(preview.data.committed)}
            </span>
          </div>

          {/* Jain's Fairness Index & Fulfilment */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(['food', 'energy', 'medical'] as const).map((resType) => (
              <div key={resType} className="rounded-lg border border-border bg-bg-elevated p-4 font-mono text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase text-text">{resType}</span>
                  <span className="inline-flex items-center gap-1 text-lime">
                    <Scale className="h-3.5 w-3.5" />
                    Jain: {preview.data.jain_fairness[resType]?.toFixed(4) ?? '—'}
                  </span>
                </div>
                <div className="flex justify-between text-text-muted">
                  <span>total_need:</span>
                  <span className="text-text">{preview.data.total_need[resType]}</span>
                </div>
                <div className="flex justify-between text-text-muted">
                  <span>total_allocated:</span>
                  <span className="text-safe font-bold">{preview.data.total_allocated[resType]}</span>
                </div>
                <div className="flex justify-between text-text-muted">
                  <span>unmet_need:</span>
                  <span className={preview.data.unmet_need[resType] > 0 ? 'text-warning' : 'text-text'}>
                    {preview.data.unmet_need[resType]}
                  </span>
                </div>
                <div className="flex justify-between text-text-muted">
                  <span>fulfilment_ratio:</span>
                  <span className="text-info">
                    {((preview.data.fulfilment_ratio[resType] ?? 0) * 100).toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Per-Shelter Transfer Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-border bg-bg-elevated text-text-muted">
                <tr>
                  <th className="px-3 py-2">Shelter</th>
                  <th className="px-3 py-2">Food (Before → +Δ → After)</th>
                  <th className="px-3 py-2">Energy (Before → +Δ → After)</th>
                  <th className="px-3 py-2">Medical (Before → +Δ → After)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {shelters.map((sh) => {
                  const alloc = preview.data.allocations[sh.id] ?? { food: 0, energy: 0, medical: 0 };
                  const before = preview.data.before_stock[sh.id] ?? {
                    food: sh.food_stock,
                    energy: sh.energy_stock,
                    medical: sh.medical_stock,
                  };
                  const after = preview.data.after_stock[sh.id] ?? {
                    food: before.food + alloc.food,
                    energy: before.energy + alloc.energy,
                    medical: before.medical + alloc.medical,
                  };
                  return (
                    <tr key={sh.id}>
                      <td className="px-3 py-2.5 font-bold text-text">
                        {sh.id} · {sh.name}
                      </td>
                      <td className="px-3 py-2.5">
                        {before.food} → <span className="text-lime font-bold">+{alloc.food}</span> →{' '}
                        <strong className="text-safe">{after.food}</strong>
                      </td>
                      <td className="px-3 py-2.5">
                        {before.energy} → <span className="text-lime font-bold">+{alloc.energy}</span> →{' '}
                        <strong className="text-safe">{after.energy}</strong>
                      </td>
                      <td className="px-3 py-2.5">
                        {before.medical} → <span className="text-lime font-bold">+{alloc.medical}</span> →{' '}
                        <strong className="text-safe">{after.medical}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-panel border border-border bg-panel p-8 text-center font-mono text-xs text-text-muted">
          Click <strong>"1. Preview Fair Allocation"</strong> to compute proposed transfers and Jain's Fairness Index
          before committing.
        </div>
      )}
    </div>
  );
};
