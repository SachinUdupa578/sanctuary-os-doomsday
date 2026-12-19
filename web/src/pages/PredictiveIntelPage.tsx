import React, { useEffect, useState } from 'react';
import { AlertTriangle, BrainCircuit, Info, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';
import { ModelStatusBadge, ZoneStatusBadge } from '../components/StatusBadge';

export const PredictiveIntelPage: React.FC = () => {
  const { snapshot, health } = useSanctuary();
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [err, setErr] = useState<string | null>(null);

  const loadMetrics = async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await api.getMetrics();
      setMetrics(res.data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load metrics from /api/metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMetrics();
  }, []);

  const zones = snapshot?.zones ?? [];
  const modelA = snapshot?.simulation?.model_a_status ?? health?.model_a_status ?? 'fallback';
  const modelB = snapshot?.simulation?.model_b_status ?? health?.model_b_status ?? 'fallback';

  const modelAMetrics = (metrics?.model_a ?? metrics?.zone_risk_model ?? {}) as Record<string, unknown>;
  const modelBMetrics = (metrics?.model_b ?? metrics?.sos_triage_model ?? {}) as Record<string, unknown>;

  const renderMetricVal = (v: unknown) => {
    if (typeof v === 'number') return v.toFixed(4);
    if (v === undefined || v === null) return '—';
    return String(v);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
            Predictive Intelligence & Model Evaluation
          </h1>
          <p className="text-sm text-text-muted">
            Live held-out metrics from <code>GET /api/metrics</code> and per-zone next-tick hazard probabilities.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ModelStatusBadge name="MODEL A" status={modelA} />
          <ModelStatusBadge name="MODEL B" status={modelB} />
          <button
            type="button"
            onClick={() => void loadMetrics()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 font-mono text-xs text-text-muted hover:border-lime/50 hover:text-text"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Model Fallback Banner */}
      {(modelA === 'fallback' || modelB === 'fallback') && (
        <div className="flex items-center gap-3 rounded-panel border border-warning/60 bg-warning/10 p-4 text-sm text-warning">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <div>
            <strong className="font-heading uppercase">MODEL FALLBACK ACTIVE:</strong>{' '}
            {modelA === 'fallback' ? 'Model A is running deterministic rule fallback. ' : ''}
            {modelB === 'fallback' ? 'Model B is running deterministic triage fallback.' : ''}
          </div>
        </div>
      )}

      {/* Scientific Honesty Note */}
      <div className="flex items-start gap-3 rounded-panel border border-info/40 bg-info/10 p-4 text-xs text-text">
        <Info className="h-4 w-4 shrink-0 text-info mt-0.5" />
        <div>
          <strong className="font-mono uppercase text-info">Model Scope & Honesty Note:</strong> Model A is a learned
          surrogate trained on trajectories of the deterministic Metro Sector Alpha simulator — not real-world disaster
          physics. Model B is a supervised triage classifier trained on synthetic SOS scenarios; low-confidence cases
          automatically set <code>needs_manual_review = true</code> for coordinator verification.
        </div>
      </div>

      {err && (
        <div className="rounded-panel border border-danger/50 bg-danger/10 p-4 font-mono text-xs text-danger">
          {err}
        </div>
      )}

      {/* Model A & Model B Held-Out Metrics */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-panel border border-border bg-panel p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <BrainCircuit className="h-5 w-5 text-lime" />
              <h2 className="font-heading text-lg font-bold uppercase text-text">
                Model A — Zone Next-Tick Hazard Classifier
              </h2>
            </div>
            <ModelStatusBadge name="STATUS" status={modelA} />
          </div>

          {loading ? (
            <div className="font-mono text-xs text-text-muted">Loading Model A metrics...</div>
          ) : (
            <div className="space-y-3 font-mono text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">MACRO F1 (HELD-OUT)</div>
                  <div className="mt-1 text-lg font-bold text-lime">
                    {renderMetricVal(modelAMetrics.macro_f1 ?? modelAMetrics.f1_macro)}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">BALANCED ACCURACY</div>
                  <div className="mt-1 text-lg font-bold text-safe">
                    {renderMetricVal(modelAMetrics.balanced_accuracy)}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">DANGEROUS RECALL</div>
                  <div className="mt-1 text-lg font-bold text-danger">
                    {renderMetricVal(modelAMetrics.dangerous_recall)}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">PERSISTENCE BASELINE F1</div>
                  <div className="mt-1 text-lg font-bold text-text-muted">
                    {renderMetricVal(
                      (modelAMetrics.baseline as Record<string, unknown> | undefined)?.macro_f1 ??
                        modelAMetrics.persistence_baseline_macro_f1,
                    )}
                  </div>
                </div>
              </div>

              {Boolean(modelAMetrics.confusion_matrix) && (
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="mb-1.5 text-[10px] text-text-subtle">CONFUSION MATRIX (RAW)</div>
                  <pre className="overflow-x-auto text-[11px] text-text-muted">
                    {JSON.stringify(modelAMetrics.confusion_matrix, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="rounded-panel border border-border bg-panel p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <BrainCircuit className="h-5 w-5 text-info" />
              <h2 className="font-heading text-lg font-bold uppercase text-text">
                Model B — SOS Triage Priority Classifier
              </h2>
            </div>
            <ModelStatusBadge name="STATUS" status={modelB} />
          </div>

          {loading ? (
            <div className="font-mono text-xs text-text-muted">Loading Model B metrics...</div>
          ) : (
            <div className="space-y-3 font-mono text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">MACRO F1 (HELD-OUT)</div>
                  <div className="mt-1 text-lg font-bold text-info">
                    {renderMetricVal(modelBMetrics.macro_f1 ?? modelBMetrics.f1_macro)}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">BALANCED ACCURACY</div>
                  <div className="mt-1 text-lg font-bold text-safe">
                    {renderMetricVal(modelBMetrics.balanced_accuracy)}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">IMMEDIATE RECALL</div>
                  <div className="mt-1 text-lg font-bold text-danger">
                    {renderMetricVal(modelBMetrics.immediate_recall)}
                  </div>
                </div>
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="text-[10px] text-text-subtle">POLICY BASELINE F1</div>
                  <div className="mt-1 text-lg font-bold text-text-muted">
                    {renderMetricVal(
                      (modelBMetrics.baseline as Record<string, unknown> | undefined)?.macro_f1 ??
                        modelBMetrics.policy_baseline_macro_f1,
                    )}
                  </div>
                </div>
              </div>

              {Boolean(modelBMetrics.confusion_matrix) && (
                <div className="rounded border border-border bg-bg-elevated p-3">
                  <div className="mb-1.5 text-[10px] text-text-subtle">CONFUSION MATRIX (RAW)</div>
                  <pre className="overflow-x-auto text-[11px] text-text-muted">
                    {JSON.stringify(modelBMetrics.confusion_matrix, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Per-Zone Probability Bars */}
      <div className="rounded-panel border border-border bg-panel p-5">
        <h2 className="mb-4 font-heading text-lg font-bold uppercase tracking-wide text-text">
          Per-Zone Next-Tick Probability Distribution (Z1–Z10)
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {zones.map((z) => (
            <div key={z.id} className="rounded-lg border border-border bg-bg-elevated p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-mono text-xs font-bold text-text">
                  {z.id} · {z.name}
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="text-text-subtle">pred:</span>
                  <ZoneStatusBadge status={z.predicted_next_status} compact />
                  <span className="text-lime">{(z.risk_confidence * 100).toFixed(1)}%</span>
                </div>
              </div>

              {/* Stacked Probability Bar */}
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-bg">
                <div className="bg-safe" style={{ width: `${z.p_safe * 100}%` }} title={`p_safe: ${z.p_safe}`} />
                <div
                  className="bg-warning"
                  style={{ width: `${z.p_warning * 100}%` }}
                  title={`p_warning: ${z.p_warning}`}
                />
                <div
                  className="bg-danger"
                  style={{ width: `${z.p_dangerous * 100}%` }}
                  title={`p_dangerous: ${z.p_dangerous}`}
                />
              </div>

              <div className="flex justify-between font-mono text-[11px] text-text-muted">
                <span className="text-safe">p_safe: {(z.p_safe * 100).toFixed(1)}%</span>
                <span className="text-warning">p_warn: {(z.p_warning * 100).toFixed(1)}%</span>
                <span className="text-danger">p_dang: {(z.p_dangerous * 100).toFixed(1)}%</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
