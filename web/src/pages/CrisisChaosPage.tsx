import React, { useState } from 'react';
import { Flame, RotateCcw, WifiOff, Zap } from 'lucide-react';
import { api } from '../api/client';
import { useSanctuary } from '../context/SanctuaryContext';
import type { ScenarioEventType } from '../types/api';

export const CrisisChaosPage: React.FC = () => {
  const { snapshot, stateVersion, scenarioGeneration, runMutation } = useSanctuary();

  const zones = snapshot?.zones ?? [];
  const roads = snapshot?.roads ?? [];
  const shelters = snapshot?.shelters ?? [];
  const events = snapshot?.recent_events ?? [];
  const isBlackout = snapshot?.simulation?.comms_blackout ?? false;

  const [eventType, setEventType] = useState<ScenarioEventType>('road_block');
  const [zoneId, setZoneId] = useState<string>('Z3');
  const [roadId, setRoadId] = useState<string>('R7');
  const [isBlocked, setIsBlocked] = useState<boolean>(true);
  const [hazardIntensity, setHazardIntensity] = useState<number>(0.9);
  const [overrideStatus, setOverrideStatus] = useState<'safe' | 'warning' | 'dangerous'>('dangerous');
  const [reason, setReason] = useState<string>('Crisis injection');
  const [shelterId, setShelterId] = useState<string>('SH1');
  const [shelterOpStatus, setShelterOpStatus] = useState<'open' | 'compromised'>('compromised');
  const [shelterCapacity, setShelterCapacity] = useState<number>(25);
  const [popDelta, setPopDelta] = useState<number>(100);
  const [stockOwnerType, setStockOwnerType] = useState<'shelter' | 'depot'>('shelter');
  const [stockOwnerId, setStockOwnerId] = useState<string>('SH3');
  const [resourceType, setResourceType] = useState<'food' | 'energy' | 'medical'>('medical');
  const [qtyDelta, setQtyDelta] = useState<number>(-15);
  const [blackoutEnabled, setBlackoutEnabled] = useState<boolean>(true);
  const [mitigationLevel, setMitigationLevel] = useState<number>(0.8);
  const [hazardTypeName, setHazardTypeName] = useState<string>('temporal_distortion');
  const [extraHazard, setExtraHazard] = useState<number>(0.4);
  const [busy, setBusy] = useState<boolean>(false);

  const fireEvent = async (type: ScenarioEventType, payload: Record<string, unknown>, label: string) => {
    setBusy(true);
    await runMutation(() => api.applyScenario(type, payload, stateVersion, scenarioGeneration), label);
    setBusy(false);
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let payload: Record<string, unknown> = {};
    switch (eventType) {
      case 'zone_hazard_set':
        payload = { zone_id: zoneId, hazard_intensity: hazardIntensity };
        break;
      case 'zone_status_override':
        payload = { zone_id: zoneId, override_status: overrideStatus, reason };
        break;
      case 'road_block':
        payload = { road_id: roadId, is_blocked: isBlocked };
        break;
      case 'shelter_status':
        payload = { shelter_id: shelterId, operational_status: shelterOpStatus };
        break;
      case 'shelter_capacity':
        payload = { shelter_id: shelterId, capacity: shelterCapacity };
        break;
      case 'population_surge':
        payload = { zone_id: zoneId, population_delta: popDelta };
        break;
      case 'stock_shock':
        payload = {
          owner_type: stockOwnerType,
          owner_id: stockOwnerType === 'depot' ? 'D1' : stockOwnerId,
          resource_type: resourceType,
          quantity_delta: qtyDelta,
        };
        break;
      case 'comms_blackout':
        payload = { enabled: blackoutEnabled };
        break;
      case 'mitigation_set':
        payload = { zone_id: zoneId, mitigation_level: mitigationLevel };
        break;
      case 'add_hazard_type':
        payload = { type_name: hazardTypeName, zone_id: zoneId, extra_hazard_intensity: extraHazard };
        break;
    }
    await fireEvent(eventType, payload, `Applied ${eventType} event.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-bold uppercase tracking-wide text-text">
            Crisis / Chaos Injection Panel
          </h1>
          <p className="text-sm text-text-muted">
            Inject all 10 canonical <code>POST /api/scenario/apply</code> events and observe real-time re-planning.
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void runMutation(
              () => api.demoReset(stateVersion, scenarioGeneration),
              'World reset to Metro Sector Alpha baseline.',
            )
          }
          className="inline-flex items-center gap-2 rounded-lg border border-danger/60 bg-danger/15 px-4 py-2 font-heading text-sm font-bold uppercase tracking-wide text-danger hover:bg-danger/25 disabled:opacity-50"
        >
          <RotateCcw className="h-4 w-4" />
          One-Click Demo Reset
        </button>
      </div>

      {/* One-Click Crisis Presets */}
      <div className="rounded-panel border border-border bg-panel p-4 space-y-3">
        <div className="flex items-center gap-2 font-heading text-base font-bold uppercase text-text">
          <Zap className="h-4 w-4 text-lime" />
          One-Click Crisis Presets
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void fireEvent(
                'comms_blackout',
                { enabled: !isBlackout },
                `Mobile comms blackout ${!isBlackout ? 'ENABLED' : 'DISABLED'}.`,
              )
            }
            className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 font-mono text-xs font-bold transition-colors ${
              isBlackout
                ? 'border-safe/60 bg-safe/15 text-safe hover:bg-safe/25'
                : 'border-danger/60 bg-danger/15 text-danger hover:bg-danger/25'
            }`}
          >
            <WifiOff className="h-4 w-4" />
            {isBlackout ? 'Restore Mobile Comms' : 'Trigger Mobile Blackout'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void fireEvent('road_block', { road_id: 'R7', is_blocked: true }, 'Blocked Road R7 (Z4 ↔ Z8).')
            }
            className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2.5 font-mono text-xs font-bold text-warning hover:bg-warning/20"
          >
            Block Road R7 (Z4↔Z8)
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void fireEvent(
                'zone_hazard_set',
                { zone_id: 'Z3', hazard_intensity: 0.9 },
                'Z3 Riverbend hazard spiked to 0.90.',
              )
            }
            className="rounded-lg border border-danger/50 bg-danger/10 px-3 py-2.5 font-mono text-xs font-bold text-danger hover:bg-danger/20"
          >
            Spike Z3 Hazard (0.90)
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void fireEvent(
                'shelter_status',
                { shelter_id: 'SH1', operational_status: 'compromised' },
                'Shelter SH1 marked COMPROMISED.',
              )
            }
            className="rounded-lg border border-danger/50 bg-danger/10 px-3 py-2.5 font-mono text-xs font-bold text-danger hover:bg-danger/20"
          >
            Compromise Shelter SH1
          </button>
        </div>
      </div>

      {/* Custom Event Builder + Live Event Audit Log */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleCustomSubmit}
          className="lg:col-span-5 rounded-panel border border-border bg-panel p-5 space-y-4 font-mono text-xs"
        >
          <div className="flex items-center gap-2 font-heading text-lg font-bold uppercase text-text">
            <Flame className="h-5 w-5 text-lime" />
            Custom Scenario Event
          </div>

          <div>
            <label className="block text-[11px] text-text-muted mb-1">EVENT TYPE (10 CANONICAL)</label>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value as ScenarioEventType)}
              className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
            >
              <option value="zone_hazard_set">zone_hazard_set</option>
              <option value="zone_status_override">zone_status_override</option>
              <option value="road_block">road_block</option>
              <option value="shelter_status">shelter_status</option>
              <option value="shelter_capacity">shelter_capacity</option>
              <option value="population_surge">population_surge</option>
              <option value="stock_shock">stock_shock</option>
              <option value="comms_blackout">comms_blackout</option>
              <option value="mitigation_set">mitigation_set</option>
              <option value="add_hazard_type">add_hazard_type</option>
            </select>
          </div>

          {(eventType === 'zone_hazard_set' ||
            eventType === 'zone_status_override' ||
            eventType === 'population_surge' ||
            eventType === 'mitigation_set' ||
            eventType === 'add_hazard_type') && (
            <div>
              <label className="block text-[11px] text-text-muted mb-1">ZONE ID</label>
              <select
                value={zoneId}
                onChange={(e) => setZoneId(e.target.value)}
                className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.id} · {z.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {eventType === 'zone_hazard_set' && (
            <div>
              <label className="block text-[11px] text-text-muted mb-1">HAZARD INTENSITY (0.0 – 1.0)</label>
              <input
                type="number"
                step={0.05}
                min={0}
                max={1}
                value={hazardIntensity}
                onChange={(e) => setHazardIntensity(Number(e.target.value))}
                className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
              />
            </div>
          )}

          {eventType === 'zone_status_override' && (
            <>
              <div>
                <label className="block text-[11px] text-text-muted mb-1">OVERRIDE STATUS</label>
                <select
                  value={overrideStatus}
                  onChange={(e) => setOverrideStatus(e.target.value as 'safe' | 'warning' | 'dangerous')}
                  className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
                >
                  <option value="safe">safe</option>
                  <option value="warning">warning</option>
                  <option value="dangerous">dangerous</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-text-muted mb-1">REASON</label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
                />
              </div>
            </>
          )}

          {eventType === 'road_block' && (
            <>
              <div>
                <label className="block text-[11px] text-text-muted mb-1">ROAD ID</label>
                <select
                  value={roadId}
                  onChange={(e) => setRoadId(e.target.value)}
                  className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
                >
                  {roads.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} ({r.from_zone_id}↔{r.to_zone_id}) {r.is_blocked ? '[BLOCKED]' : '[OPEN]'}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-text">
                <input
                  type="checkbox"
                  checked={isBlocked}
                  onChange={(e) => setIsBlocked(e.target.checked)}
                />
                is_blocked = true
              </label>
            </>
          )}

          {(eventType === 'shelter_status' || eventType === 'shelter_capacity') && (
            <div>
              <label className="block text-[11px] text-text-muted mb-1">SHELTER ID</label>
              <select
                value={shelterId}
                onChange={(e) => setShelterId(e.target.value)}
                className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
              >
                {shelters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} · {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {eventType === 'shelter_status' && (
            <div>
              <label className="block text-[11px] text-text-muted mb-1">OPERATIONAL STATUS</label>
              <select
                value={shelterOpStatus}
                onChange={(e) => setShelterOpStatus(e.target.value as 'open' | 'compromised')}
                className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
              >
                <option value="open">open</option>
                <option value="compromised">compromised</option>
              </select>
            </div>
          )}

          {eventType === 'shelter_capacity' && (
            <div>
              <label className="block text-[11px] text-text-muted mb-1">NEW CAPACITY</label>
              <input
                type="number"
                min={0}
                value={shelterCapacity}
                onChange={(e) => setShelterCapacity(Number(e.target.value))}
                className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
              />
            </div>
          )}

          {eventType === 'population_surge' && (
            <div>
              <label className="block text-[11px] text-text-muted mb-1">POPULATION DELTA</label>
              <input
                type="number"
                value={popDelta}
                onChange={(e) => setPopDelta(Number(e.target.value))}
                className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
              />
            </div>
          )}

          {eventType === 'stock_shock' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">OWNER TYPE</label>
                  <select
                    value={stockOwnerType}
                    onChange={(e) => setStockOwnerType(e.target.value as 'shelter' | 'depot')}
                    className="w-full rounded border border-border bg-bg px-2 py-1.5 text-text"
                  >
                    <option value="shelter">shelter</option>
                    <option value="depot">depot</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">OWNER ID</label>
                  <select
                    value={stockOwnerType === 'depot' ? 'D1' : stockOwnerId}
                    onChange={(e) => setStockOwnerId(e.target.value)}
                    disabled={stockOwnerType === 'depot'}
                    className="w-full rounded border border-border bg-bg px-2 py-1.5 text-text"
                  >
                    {stockOwnerType === 'depot' ? (
                      <option value="D1">D1</option>
                    ) : (
                      shelters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">RESOURCE</label>
                  <select
                    value={resourceType}
                    onChange={(e) => setResourceType(e.target.value as 'food' | 'energy' | 'medical')}
                    className="w-full rounded border border-border bg-bg px-2 py-1.5 text-text"
                  >
                    <option value="food">food</option>
                    <option value="energy">energy</option>
                    <option value="medical">medical</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">QUANTITY DELTA</label>
                  <input
                    type="number"
                    value={qtyDelta}
                    onChange={(e) => setQtyDelta(Number(e.target.value))}
                    className="w-full rounded border border-border bg-bg px-2 py-1.5 text-text"
                  />
                </div>
              </div>
            </div>
          )}

          {eventType === 'comms_blackout' && (
            <label className="flex items-center gap-2 text-text">
              <input
                type="checkbox"
                checked={blackoutEnabled}
                onChange={(e) => setBlackoutEnabled(e.target.checked)}
              />
              enabled = true (Mobile returns 503 COMMS_BLACKOUT)
            </label>
          )}

          {eventType === 'mitigation_set' && (
            <div>
              <label className="block text-[11px] text-text-muted mb-1">MITIGATION LEVEL (0.0 – 1.0)</label>
              <input
                type="number"
                step={0.05}
                min={0}
                max={1}
                value={mitigationLevel}
                onChange={(e) => setMitigationLevel(Number(e.target.value))}
                className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
              />
            </div>
          )}

          {eventType === 'add_hazard_type' && (
            <div className="space-y-2">
              <div>
                <label className="block text-[11px] text-text-muted mb-1">HAZARD TYPE NAME</label>
                <input
                  type="text"
                  value={hazardTypeName}
                  onChange={(e) => setHazardTypeName(e.target.value)}
                  className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
                />
              </div>
              <div>
                <label className="block text-[11px] text-text-muted mb-1">EXTRA HAZARD INTENSITY</label>
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={1}
                  value={extraHazard}
                  onChange={(e) => setExtraHazard(Number(e.target.value))}
                  className="w-full rounded border border-border bg-bg px-3 py-2 text-text"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-lime py-2.5 font-heading text-sm font-bold uppercase tracking-wide text-bg hover:bg-lime/90 disabled:opacity-50"
          >
            {busy ? 'Injecting...' : 'Apply Scenario Event'}
          </button>
        </form>

        {/* Live Event Audit Log */}
        <div className="lg:col-span-7 rounded-panel border border-border bg-panel p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-heading text-lg font-bold uppercase text-text">
              Live Event Audit Log (recent_events)
            </h2>
            <span className="font-mono text-xs text-text-subtle">{events.length} entries</span>
          </div>
          {events.length === 0 ? (
            <div className="rounded border border-border/60 bg-bg-elevated p-6 text-center font-mono text-xs text-text-subtle">
              No events logged yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {events.map((ev) => (
                <div key={ev.id} className="rounded border border-border/60 bg-bg-elevated p-3 font-mono text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          ev.severity === 'critical'
                            ? 'bg-danger/20 text-danger'
                            : ev.severity === 'warning'
                            ? 'bg-warning/20 text-warning'
                            : 'bg-info/15 text-info'
                        }`}
                      >
                        {ev.severity}
                      </span>
                      <span className="text-lime">{ev.event_type}</span>
                      <span className="text-text-subtle">· tick {ev.simulation_tick}</span>
                    </div>
                    <span className="text-[10px] text-text-subtle">
                      {ev.created_at ? new Date(ev.created_at).toLocaleTimeString() : ''}
                    </span>
                  </div>
                  <div className="mt-1.5 text-text">{ev.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
