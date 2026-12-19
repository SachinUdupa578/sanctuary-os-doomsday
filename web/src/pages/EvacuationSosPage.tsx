import React, { useState } from 'react';
import { AlertOctagon, Check, Compass, ShieldAlert, X } from 'lucide-react';
import { api, SanctuaryApiError } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';
import { AssignmentStatusBadge, PriorityBadge } from '../components/StatusBadge';
import type { RoutePlanResponseData, SosPriority } from '../types/api';

const PRIORITY_RANK: Record<SosPriority, number> = {
  immediate: 0,
  urgent: 1,
  routine: 2,
};

export const EvacuationSosPage: React.FC = () => {
  const { snapshot, stateVersion, scenarioGeneration, runMutation } = useSanctuary();

  const zones = snapshot?.zones ?? [];
  const shelters = snapshot?.shelters ?? [];
  const sosReports = [...(snapshot?.sos_reports ?? [])].sort((a, b) => {
    const r = PRIORITY_RANK[a.effective_priority] - PRIORITY_RANK[b.effective_priority];
    if (r !== 0) return r;
    return (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id);
  });
  const assignments = snapshot?.assignments ?? [];
  const hazardReports = snapshot?.hazard_reports ?? [];

  const [overrideTargetId, setOverrideTargetId] = useState<string | null>(null);
  const [manualPriority, setManualPriority] = useState<SosPriority>('immediate');
  const [overrideReason, setOverrideReason] = useState<string>('Coordinator verified critical triage');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Route Preview Tool
  const [previewZoneId, setPreviewZoneId] = useState<string>('Z6');
  const [previewGroupSize, setPreviewGroupSize] = useState<number>(10);
  const [previewShelterId, setPreviewShelterId] = useState<string>('');
  const [previewResult, setPreviewResult] = useState<RoutePlanResponseData | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);

  const handleSosOverride = async (sosId: string, priority: SosPriority | null) => {
    setBusyId(sosId);
    await runMutation(
      () =>
        api.overrideSos(
          sosId,
          priority,
          priority ? overrideReason : 'Manual priority override cleared',
          stateVersion,
          scenarioGeneration,
        ),
      priority ? `SOS ${sosId} priority overridden to ${priority.toUpperCase()}.` : `Cleared override on ${sosId}.`,
    );
    setBusyId(null);
    setOverrideTargetId(null);
  };

  const handleReviewHazard = async (reportId: string, reviewStatus: 'approved' | 'rejected') => {
    setBusyId(reportId);
    await runMutation(
      () => api.reviewHazardReport(reportId, reviewStatus, stateVersion, scenarioGeneration),
      `Hazard report ${reportId} ${reviewStatus}.`,
    );
    setBusyId(null);
  };

  const handleRoutePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewResult(null);
    try {
      const res = await api.planRoute(previewZoneId, previewGroupSize, previewShelterId || null);
      setPreviewResult(res.data);
    } catch (err) {
      if (err instanceof SanctuaryApiError) {
        setPreviewError(`[${err.code}] ${err.message}`);
      } else {
        setPreviewError('Failed to preview route.');
      }
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
          Evacuation Operations & SOS Triage Queue
        </h1>
        <p className="text-sm text-text-muted">
          Ordered by <code>effective_priority</code>, arrival time, and ID. Model B predictions and manual overrides are
          tracked distinctly.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: SOS Triage Queue + Assignments */}
        <div className="xl:col-span-8 space-y-4">
          <div className="rounded-panel border border-border bg-panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-heading text-lg font-bold uppercase text-text">
                Live SOS Triage Queue ({sosReports.length})
              </h2>
            </div>

            {sosReports.length === 0 ? (
              <div className="rounded border border-border/60 bg-bg-elevated p-6 text-center font-mono text-xs text-text-subtle">
                No SOS reports in current scenario generation.
              </div>
            ) : (
              <div className="space-y-3">
                {sosReports.map((sos) => {
                  const asg = assignments.find((a) => a.sos_id === sos.id);
                  const isNoRoute = sos.status === 'unroutable' || asg?.status === 'no_route';
                  return (
                    <div
                      key={sos.id}
                      className={`rounded-lg border p-4 ${
                        isNoRoute ? 'border-danger/70 bg-danger/10' : 'border-border bg-bg-elevated'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-text">{sos.id}</span>
                          <PriorityBadge priority={sos.effective_priority} />
                          <AssignmentStatusBadge status={sos.status} />
                          {sos.needs_manual_review && (
                            <span className="inline-flex items-center gap-1 rounded border border-warning/60 bg-warning/15 px-2 py-0.5 font-mono text-[10px] font-bold text-warning">
                              <ShieldAlert className="h-3 w-3" /> NEEDS MANUAL REVIEW
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setOverrideTargetId(overrideTargetId === sos.id ? null : sos.id)}
                          className="rounded border border-border bg-panel px-2.5 py-1 font-mono text-[11px] text-text-muted hover:border-lime/50 hover:text-lime"
                        >
                          Override Priority
                        </button>
                      </div>

                      {/* Distinct Triage & Assignment Metadata */}
                      <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-text-subtle">zone:</span>{' '}
                          <strong className="text-text">{sos.zone_id}</strong> ({sos.group_size} ppl)
                        </div>
                        <div>
                          <span className="text-text-subtle">predicted:</span>{' '}
                          <span className="uppercase text-info">{sos.predicted_priority}</span>
                        </div>
                        <div>
                          <span className="text-text-subtle">triage_score:</span>{' '}
                          <span className="text-text">{sos.triage_score.toFixed(2)}</span>
                        </div>
                        <div>
                          <span className="text-text-subtle">confidence:</span>{' '}
                          <span className="text-lime">{(sos.triage_confidence * 100).toFixed(0)}%</span>
                        </div>
                      </div>

                      {sos.manual_priority && (
                        <div className="mt-1.5 font-mono text-[11px] text-warning">
                          manual_priority: <strong>{sos.manual_priority.toUpperCase()}</strong>
                          {sos.manual_priority_reason ? ` — "${sos.manual_priority_reason}"` : ''}
                        </div>
                      )}

                      {sos.note && <p className="mt-1.5 text-xs text-text-muted">"{sos.note}"</p>}

                      {/* Assignment / Route Details */}
                      {isNoRoute ? (
                        <div className="mt-3 flex items-center gap-2 rounded border border-danger/60 bg-danger/15 px-3 py-2 font-mono text-xs text-danger">
                          <AlertOctagon className="h-4 w-4 shrink-0" />
                          <span>
                            NO FEASIBLE ROUTE ({asg?.reroute_reason ?? 'Disconnected or no shelter capacity'})
                          </span>
                        </div>
                      ) : asg ? (
                        <div className="mt-3 rounded border border-border/70 bg-panel px-3 py-2 font-mono text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-safe">
                              {asg.id} → Shelter <strong>{asg.shelter_id}</strong> (v{asg.route_version})
                            </span>
                            <span className="text-text-muted">
                              total_cost: <strong className="text-text">{asg.total_cost?.toFixed(1) ?? '—'}</strong>
                            </span>
                          </div>
                          <div className="mt-1 text-lime">
                            route_path: {asg.route_path.join(' → ') || '—'}
                          </div>
                          {asg.reroute_reason && (
                            <div className="mt-0.5 text-[11px] text-text-subtle">reason: {asg.reroute_reason}</div>
                          )}
                        </div>
                      ) : null}

                      {/* Inline Priority Override Form */}
                      {overrideTargetId === sos.id && (
                        <div className="mt-3 space-y-2 rounded border border-warning/50 bg-panel p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={manualPriority}
                              onChange={(e) => setManualPriority(e.target.value as SosPriority)}
                              className="rounded border border-border bg-bg px-2.5 py-1 font-mono text-xs text-text"
                            >
                              <option value="immediate">immediate</option>
                              <option value="urgent">urgent</option>
                              <option value="routine">routine</option>
                            </select>
                            <input
                              type="text"
                              value={overrideReason}
                              onChange={(e) => setOverrideReason(e.target.value)}
                              placeholder="Reason..."
                              className="flex-1 rounded border border-border bg-bg px-2.5 py-1 text-xs text-text"
                            />
                            <button
                              type="button"
                              disabled={busyId === sos.id}
                              onClick={() => void handleSosOverride(sos.id, manualPriority)}
                              className="rounded bg-warning px-3 py-1 font-mono text-xs font-bold text-bg hover:bg-warning/90"
                            >
                              Save
                            </button>
                            {sos.manual_priority && (
                              <button
                                type="button"
                                disabled={busyId === sos.id}
                                onClick={() => void handleSosOverride(sos.id, null)}
                                className="rounded border border-border px-2.5 py-1 font-mono text-xs text-text-muted hover:text-text"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Route Preview Tool + Pending Hazard Reports */}
        <div className="xl:col-span-4 space-y-6">
          {/* Route Preview Tool */}
          <div className="rounded-panel border border-border bg-panel p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-lime" />
              <h2 className="font-heading text-base font-bold uppercase text-text">
                Route Preview Tool (Read-Only)
              </h2>
            </div>
            <p className="text-xs text-text-muted">
              Tests <code>POST /api/routes/plan</code> without reserving shelter capacity.
            </p>

            <form onSubmit={handleRoutePreview} className="space-y-3 font-mono text-xs">
              <div>
                <label className="block text-[11px] text-text-muted mb-1">ORIGIN ZONE</label>
                <select
                  value={previewZoneId}
                  onChange={(e) => setPreviewZoneId(e.target.value)}
                  className="w-full rounded border border-border bg-bg px-2.5 py-1.5 text-text"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.id} · {z.name} ({z.effective_status})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">GROUP SIZE</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={previewGroupSize}
                    onChange={(e) => setPreviewGroupSize(Number(e.target.value))}
                    className="w-full rounded border border-border bg-bg px-2.5 py-1.5 text-text"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">PREFERRED SHELTER</label>
                  <select
                    value={previewShelterId}
                    onChange={(e) => setPreviewShelterId(e.target.value)}
                    className="w-full rounded border border-border bg-bg px-2.5 py-1.5 text-text"
                  >
                    <option value="">Auto (Best)</option>
                    {shelters.map((sh) => (
                      <option key={sh.id} value={sh.id}>
                        {sh.id} ({sh.available_capacity} free)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={previewLoading}
                className="w-full rounded-lg bg-lime py-2 font-heading text-sm font-bold uppercase tracking-wide text-bg hover:bg-lime/90 disabled:opacity-50"
              >
                {previewLoading ? 'Computing...' : 'Preview Optimal Route'}
              </button>
            </form>

            {previewError && (
              <div className="rounded border border-danger/60 bg-danger/15 p-3 font-mono text-xs text-danger">
                {previewError}
              </div>
            )}

            {previewResult && (
              <div className="rounded border border-safe/50 bg-safe/10 p-3 font-mono text-xs space-y-1">
                <div className="font-bold text-safe">
                  FEASIBLE → {previewResult.shelter_id} (cost {previewResult.total_cost?.toFixed(1)})
                </div>
                <div className="text-lime">Path: {previewResult.route_path.join(' → ')}</div>
                <div className="text-text-muted">Roads: {previewResult.road_ids.join(', ')}</div>
                {previewResult.explanation && (
                  <div className="text-[11px] text-text-muted">{previewResult.explanation}</div>
                )}
              </div>
            )}
          </div>

          {/* Pending Hazard Reports Feed */}
          <div className="rounded-panel border border-border bg-panel p-4 space-y-3">
            <h2 className="font-heading text-base font-bold uppercase text-text">
              Responder Hazard Reports
            </h2>
            {hazardReports.length === 0 ? (
              <div className="rounded border border-border/60 bg-bg-elevated p-4 text-center font-mono text-xs text-text-subtle">
                No responder hazard reports yet.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                {hazardReports.map((hr) => (
                  <div key={hr.id} className="rounded-lg border border-border bg-bg-elevated p-3 space-y-2">
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="font-bold text-text">
                        {hr.id} · {hr.zone_id} {hr.road_id ? `(${hr.road_id})` : ''}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          hr.review_status === 'approved'
                            ? 'bg-safe/15 text-safe'
                            : hr.review_status === 'rejected'
                            ? 'bg-danger/15 text-danger'
                            : 'bg-warning/15 text-warning'
                        }`}
                      >
                        {hr.review_status}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-text-muted">
                      type: <strong className="text-text">{hr.hazard_type}</strong> · severity:{' '}
                      <strong className="text-warning">{hr.severity}/5</strong>
                    </div>
                    {hr.note && <p className="text-xs text-text-muted">{hr.note}</p>}

                    {hr.review_status === 'pending' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyId === hr.id}
                          onClick={() => void handleReviewHazard(hr.id, 'approved')}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-safe/20 border border-safe/50 py-1 font-mono text-[11px] font-bold text-safe hover:bg-safe/30"
                        >
                          <Check className="h-3.5 w-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === hr.id}
                          onClick={() => void handleReviewHazard(hr.id, 'rejected')}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-danger/15 border border-danger/50 py-1 font-mono text-[11px] font-bold text-danger hover:bg-danger/25"
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
