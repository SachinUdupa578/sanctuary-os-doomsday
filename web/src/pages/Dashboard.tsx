import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Multiverse3DCanvas, { type MultiverseView } from '../components/Multiverse3DCanvas';
import IncomingCommsCall from '../components/IncomingCommsCall';
import HeroAvatar from '../components/HeroAvatar';
import { api, API_BASE_URL } from '../lib/api';
import { useCommandStream } from '../lib/useCommandStream';
import type { Alert, BriefingRequest, CommsCallItem, CommandEvent, Hero, Mission, Planet, SafetyEvaluation, UniverseSummary } from '../types';

const HAZARD_LABELS: Record<string, string> = {
  QUANTUM_STORM: 'Quantum storm', RADIATION_FLARE: 'Radiation flare',
  ASTEROID_BARRAGE: 'Orbital debris impact', VOID_RIFT: 'Dimensional rift',
  PLASMA_SURGE: 'Plasma surge', THERMAL_COLLAPSE: 'Thermal collapse',
  SEISMIC_WARNING: 'Seismic instability', BIO_HAZARD: 'Toxic contamination',
};

function eventText(event: CommandEvent): { text: string; tone: string } {
  const payload = event.payload;
  if (event.type === 'CIVILIAN_ALERT') {
    const alert = payload.alert as Alert | undefined;
    return { text: `CIVILIAN SOS · ${alert?.source_zone ?? alert?.source_planet_id ?? 'Unknown zone'} · ${alert?.civilian_count ?? 0} civilians`, tone: 'danger' };
  }
  if (event.type === 'HERO_ASSIGNED' || event.type === 'MISSION_DISPATCHED') {
    const mission = payload.mission as Mission | undefined;
    return { text: `${mission?.hero_name ?? 'Field unit'} assigned to ${mission?.source_zone ?? 'crisis zone'}.`, tone: 'normal' };
  }
  if (event.type === 'CONVOY_PROGRESS') {
    const mission = payload.mission as Mission | undefined;
    return { text: `TRANSPORT UPDATE · ${mission?.hero_name ?? payload.hero_id ?? 'Field unit'} · ${Math.round(Number(mission?.progress_pct ?? 0))}%`, tone: 'normal' };
  }
  if (event.type === 'HERO_ORDER_ACKNOWLEDGED') return { text: `ORDER ACKNOWLEDGED · ${payload.hero_id ?? 'Field unit'}`, tone: 'normal' };
  if (event.type === 'EVACUEES_BOARDED') return { text: `BOARDING COMPLETE · ${payload.hero_id ?? 'Field unit'}`, tone: 'normal' };
  if (event.type === 'HERO_STATUS_PING') return { text: `FIELD PING · ${payload.hero_name ?? payload.hero_id} · ${payload.message ?? 'Link active'}`, tone: 'normal' };
  if (event.type === 'TRANSPORT_HAZARD') return { text: `${String(payload.hazard_type ?? 'TRANSPORT HAZARD').replaceAll('_', ' ')} · ${payload.result ?? 'ROUTE CHECK'}`, tone: 'warning' };
  if (event.type === 'PLANET_DESTROYED') return { text: `PLANET COMPROMISED · ${payload.planet?.name ?? 'Unknown zone'} · route recalculated`, tone: 'danger' };
  if (event.type === 'PHASE2_TRIGGERED') return { text: `PHASE 2 RELOCATION · ${payload.hero_id ?? 'HERO'} · permanent route launched`, tone: 'normal' };
  if (event.type === 'HERO_MISSION_COMPLETE') return { text: `${payload.hero_name ?? 'Field unit'} reports evacuation complete.`, tone: 'safe' };
  if (event.type === 'WHAT_IF_EXECUTED') return { text: `SIMULATION · ${String(payload.scenario_id ?? '').replaceAll('_', ' ')}`, tone: 'warning' };
  return { text: event.type.replaceAll('_', ' '), tone: 'normal' };
}

function taskLabel(count: number): string {
  return `${count} ACTIVE TASK${count === 1 ? '' : 'S'}`;
}

function rosterDisplayName(hero: Hero): string {
  return hero.name.replace(/\s*\(Callsign:\s*[^)]+\)/i, '').trim();
}

function routeSteps(mission: Mission): string[] {
  const values = new Set<string>();
  for (const segment of mission.segments) {
    for (const node of segment.route ?? []) values.add(node);
    if (segment.planet_id) values.add(segment.planet_id);
    if (segment.required_final_planet_id) values.add(segment.required_final_planet_id);
  }
  return [...values];
}

function MiniMetric({ label, value, tone = '' }: { label: string; value: string | number; tone?: string }) {
  return <div className={`mini-metric ${tone}`}><span>{label}</span><strong>{value}</strong></div>;
}

export default function Dashboard() {
  const { telemetry, events, connected, latency } = useCommandStream();
  const [universes, setUniverses] = useState<UniverseSummary[]>([]);
  const [heroes, setHeroes] = useState<Hero[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const alertsRef = useRef<Alert[]>([]);
  alertsRef.current = alerts;
  const [missions, setMissions] = useState<Mission[]>([]);
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);
  const [stabilizedAlert, setStabilizedAlert] = useState<Alert | null>(null);
  const [focusMode, setFocusMode] = useState<MultiverseView>('overview');
  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [selectedPlanet, setSelectedPlanet] = useState<(Planet & { safety?: SafetyEvaluation }) | null>(null);
  const [reasoning, setReasoning] = useState('Command intelligence standing by. A live distress alert will populate the assignment assessment.');
  const [feedback, setFeedback] = useState('COMMAND NETWORK READY');
  const [transmissions, setTransmissions] = useState<CommsCallItem[]>([]);
  const [audioArmed, setAudioArmed] = useState(false);
  const [mobileInfoOpen, setMobileInfoOpen] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState({ connected_civilian_devices: 0, connected_hero_devices: 0, lan_ipv4: null as string | null, lan_backend_url: null as string | null });
  const seenEvents = useRef(new Set<number>());
  const resetEventId = useRef(0);

  useEffect(() => {
    let active = true;
    const refresh = () => void api.health().then((status) => {
      if (active) setDeviceStatus(status);
    }).catch(() => undefined);
    refresh();
    const timer = window.setInterval(refresh, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    void api.dashboard().then((snapshot) => {
      setHeroes(snapshot.heroes);
      setAlerts(snapshot.alerts);
      setMissions(snapshot.missions);
      const mostRecent = [...snapshot.alerts].reverse().find((item) => item.status === 'ACTIVE' || item.status === 'IN_PROGRESS');
      if (mostRecent) { setSelectedAlertId(mostRecent.alert_id); setFocusMode('planet'); }
      const latestMission = [...snapshot.missions].reverse()[0];
      if (latestMission) setReasoning(latestMission.assignment_reasoning);
    }).catch(() => setFeedback('BACKEND OFFLINE · START FASTAPI ON PORT 8000'));
    void api.universes().then((result) => setUniverses(result.universes)).catch(() => setFeedback('MULTIVERSE GRAPH UNAVAILABLE'));
  }, []);

  useEffect(() => {
    if (telemetry?.hero_roster) setHeroes(telemetry.hero_roster);
  }, [telemetry]);


  useEffect(() => {
    const convoys = telemetry?.active_convoy_positions ?? [];
    if (!convoys.length) return;
    const latest = new Map(convoys.map((convoy) => [convoy.mission_id, convoy]));
    setMissions((current) => {
      let changed = false;
      const next = current.map((mission) => {
        const convoy = latest.get(mission.mission_id);
        if (!convoy) return mission;
        const progress = Number(convoy.progress_pct ?? mission.progress_pct ?? 0);
        const eta = Number(convoy.eta_seconds ?? mission.eta_seconds ?? 0);
        if (progress === (mission.progress_pct ?? 0) && eta === (mission.eta_seconds ?? 0)) return mission;
        changed = true;
        return { ...mission, progress_pct: progress, eta_seconds: eta };
      });
      return changed ? next : current;
    });
  }, [telemetry?.active_convoy_positions]);

  const addTransmission = useCallback((item: CommsCallItem) => {
    setTransmissions((current) => current.some((entry) => entry.id === item.id) ? current : [...current, item].slice(-24));
  }, []);

  useEffect(() => {
    for (const event of events) {
      if (seenEvents.current.has(event.id)) continue;
      seenEvents.current.add(event.id);
      const payload = event.payload;

      if (event.type === 'COMMS_AUDIO' && payload.target_channel === 'dashboard') {
        const isCivilianSos = payload.speaker_type === 'civilian_sos' && payload.event_type === 'alert';
        const isHeroStatus = payload.speaker_type === 'hero'
          && (payload.event_type === 'hero_accepted' || payload.event_type === 'hero_completed');
        if (!isCivilianSos && !isHeroStatus) continue;
        const heroId = typeof payload.hero_id === 'string' ? payload.hero_id : undefined;
        const speakerType = isCivilianSos ? 'civilian_sos' : 'hero';
        const eventType = isHeroStatus ? payload.event_type as 'hero_accepted' | 'hero_completed' : 'alert';
        addTransmission({
          id: `audio-${event.id}`, hero_id: heroId, speaker_type: speakerType, target_channel: 'dashboard',
          caller_gender: payload.caller_gender === 'Male' ? 'Male' : 'Female', event_type: eventType,
          mission_id: String(payload.mission_id ?? ''), source_zone: String(payload.source_zone ?? ''),
          destination_zone: String(payload.destination_zone ?? payload.safe_zone ?? ''),
          threat_type: String(payload.threat_type ?? ''), route_notes: payload.route_notes,
          evacuee_count: Number(payload.evacuee_count ?? payload.civilian_count ?? 0),
          custom_notes: String(payload.custom_notes ?? ''), display_label: String(payload.display_label ?? (speakerType === 'civilian_sos' ? 'CIVILIAN SOS' : 'FIELD STATUS')),
        });
      }

      if (event.type === 'MULTIVERSE_RESET' && event.id !== resetEventId.current) {
        resetEventId.current = event.id;
        setAlerts([]); setMissions([]); setSelectedAlertId(null); setStabilizedAlert(null); setSelectedHeroId(null);
        setSelectedPlanet(null); setFocusMode('overview'); setTransmissions([]);
        setReasoning('Clean baseline restored. Command intelligence is standing by.');
        setFeedback('MULTIVERSE RESET · CLEAN BASELINE');
        continue;
      }

      if (event.type === 'CIVILIAN_ALERT' && payload.alert) {
        const alert = payload.alert as Alert;
        setAlerts((current) => current.some((item) => item.alert_id === alert.alert_id) ? current : [...current, alert].slice(-80));
        setSelectedAlertId(alert.alert_id);
        setStabilizedAlert(null);
        setFocusMode('planet');
      }

      if (event.type === 'HERO_ASSIGNED' && payload.mission) {
        const mission = payload.mission as Mission;
        setMissions((current) => current.some((item) => item.mission_id === mission.mission_id) ? current : [...current, mission].slice(-80));
        setSelectedAlertId(mission.alert_id);
        setFocusMode('planet');
        setReasoning(mission.assignment_reasoning);
      }

      if (event.type === 'MISSION_DISPATCHED' && payload.mission) {
        const mission = payload.mission as Mission;
        setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? mission : item));
      }

      if (event.type === 'CONVOY_PROGRESS' && payload.mission) {
        const mission = payload.mission as Mission;
        setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? mission : item)
          .concat(current.some((item) => item.mission_id === mission.mission_id) ? [] : [mission]));
      }

      if (event.type === 'HERO_MISSION_COMPLETE') {
        const mission = payload.mission as Mission | undefined;
        if (mission) {
          setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? mission : item));
          const resolved = alertsRef.current.find((alert) => alert.alert_id === mission.alert_id);
          if (resolved) setStabilizedAlert({ ...resolved, status: 'RESOLVED' });
          setAlerts((current) => current.map((alert) => alert.alert_id === mission.alert_id ? { ...alert, status: 'RESOLVED' } : alert));
        }
      }

      if (['HERO_ORDER_ACKNOWLEDGED', 'EVACUEES_BOARDED', 'HERO_STATUS_PING'].includes(event.type)) {
        setFeedback(eventText(event).text);
        const mission = payload.mission as Mission | undefined;
        if (mission) setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? mission : item));
      }
      if (['TRANSPORT_HAZARD', 'PLANET_DESTROYED', 'WHAT_IF_EXECUTED', 'PHASE2_TRIGGERED'].includes(event.type)) {
        setFeedback(eventText(event).text);
        if (payload.mission) {
          const mission = payload.mission as Mission;
          setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? mission : item));
        }
      }
    }
  }, [events, addTransmission]);

  const activeAlerts = useMemo(() => alerts.filter((alert) => alert.status === 'ACTIVE' || alert.status === 'IN_PROGRESS'), [alerts]);
  const selectedAlert = activeAlerts.find((alert) => alert.alert_id === selectedAlertId) ?? activeAlerts[activeAlerts.length - 1] ?? null;
  const focusedAlert = selectedAlert ?? stabilizedAlert;
  const selectedMission = focusedAlert ? missions.find((mission) => mission.alert_id === focusedAlert.alert_id) ?? null : null;
  const activeMission = (selectedMission?.status !== 'COMPLETE' ? selectedMission : null) ?? [...missions].reverse().find((mission) => mission.status !== 'COMPLETE') ?? null;
  const selectedHero = heroes.find((hero) => hero.id === selectedHeroId);
  const currentCrisis = telemetry?.active_crisis_level ?? 'L1';

  const selectPlanet = useCallback((planet: Planet | null) => {
    setSelectedPlanet(planet);
    if (planet) void api.planet(planet.id).then((detail) => setSelectedPlanet((current) =>
      current?.id === planet.id ? { ...planet, ...detail, safety: detail.safety } as Planet & { safety?: SafetyEvaluation } : current
    )).catch(() => undefined);
  }, []);

  const runCommand = async (label: string, action: () => Promise<unknown>) => {
    setFeedback(`${label.toUpperCase()} · RUNNING`);
    try {
      await action();
      setFeedback(`${label.toUpperCase()} · COMPLETE`);
      const graph = await api.universes();
      setUniverses(graph.universes);
    } catch (error) {
      setFeedback(`${label.toUpperCase()} · ${error instanceof Error ? error.message : 'FAILED'}`);
    }
  };

  const dispatchMission = async () => {
    if (!selectedMission) return;
    await runCommand('Dispatch order', async () => {
      const updated = await api.dispatch(selectedMission.mission_id);
      setMissions((current) => current.map((mission) => mission.mission_id === updated.mission_id ? updated : mission));
    });
  };

  const latestEvents = [...events].reverse().slice(0, 12);
  const convoyCount = telemetry?.active_convoy_positions.length ?? 0;
  const activeFocusAlert = focusedAlert;
  const mobileBackendUrl = deviceStatus.lan_backend_url || API_BASE_URL || `http://${window.location.hostname}:8000`;
  const mobileWebSocketUrl = mobileBackendUrl.replace(/^http/i, 'ws') + '/ws/command';

  return (
    <div className="director-shell">
      <header className="director-topbar">
        <div className="director-brand">
          <span className="director-brand-mark">S</span>
          <span><strong>SANCTUARY OS</strong><small>TACTICAL MULTIVERSE COMMAND</small></span>
        </div>
        <div className="director-top-status">
          <span className={`top-status crisis-${currentCrisis.toLowerCase()}`}><i />{currentCrisis} · {String(telemetry?.active_crisis_config?.name ?? 'ADVISORY')}</span>
          <span className={`top-status ${connected ? 'online' : 'offline'}`}><i />{connected ? `LIVE · ${latency ?? 0} MS` : 'REST FALLBACK'}</span>
          <span className="top-stat">ALERTS <b>{telemetry?.active_alerts_count ?? 0}</b></span>
          <span className="top-stat">IN TRANSIT <b>{telemetry?.evacuees_in_transit ?? 0}</b></span>
          <span className="top-stat danger-text">UNMET <b>{telemetry?.unmet_needs_total ?? 0}</b></span>
        </div>
        <nav className="director-links">
          <button type="button" className="mobile-expo-trigger" aria-expanded={mobileInfoOpen} onClick={() => setMobileInfoOpen((value) => !value)}>MOBILE / EXPO GO</button>
          {mobileInfoOpen && <div className="mobile-expo-popover">
            <strong>MOBILE FIELD NETWORK</strong>
            <span>LAN BACKEND · {mobileBackendUrl}</span>
            <span>CIVILIAN DEVICES · {deviceStatus.connected_civilian_devices}</span>
            <span>HERO DEVICES · {deviceStatus.connected_hero_devices}</span>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(mobileBackendUrl)}>COPY EXPO API URL</button>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(`EXPO_PUBLIC_API_BASE_URL=${mobileBackendUrl}\nEXPO_PUBLIC_WS_URL=${mobileWebSocketUrl}`)}>COPY API + WS SETTINGS</button>
            <small>{deviceStatus.lan_ipv4 ? `LAN ADDRESS DETECTED · ${deviceStatus.lan_ipv4}` : 'LAN ADDRESS NOT DETECTED · USE ipconfig TO FIND YOUR WI-FI IPv4.'}</small>
          </div>}
        </nav>
      </header>

      <main className="director-body">
        <section className="director-main-column">
          <article className="panel viewer-panel">
            <div className="viewer-panel-head">
              <div><div className="panel-title">Multiverse viewer</div><div className="panel-subtitle">BLACK-SPACE TACTICAL MAP · ALERT-FOCUSED INSPECTION</div></div>
              <div className="viewer-head-state"><span>{activeMission ? 'ROUTE ACTIVE' : 'STANDBY'}</span><b>{universes.length} UNIVERSES</b></div>
            </div>
            <Multiverse3DCanvas
              universes={universes}
              telemetry={telemetry}
              activeAlert={activeFocusAlert}
              activeMission={activeMission}
              focusMode={focusMode}
              onSelectPlanet={selectPlanet}
            />
          </article>

          <div className="director-lower-left">
            <article className="panel crisis-plan-panel">
              <div className="crisis-card-top">
                <div><div className="eyebrow">LIVE CRISIS / ALERT FOCUS</div>
                  <h2>{focusedAlert ? (focusedAlert.source_zone ?? focusedAlert.source_planet_id) : 'No active distress alerts'}</h2>
                  <p>{focusedAlert ? `${HAZARD_LABELS[focusedAlert.hazard_type] ?? focusedAlert.hazard_type.replaceAll('_', ' ')} · ${focusedAlert.civilian_count.toLocaleString()} civilians · ${focusedAlert.origin_universe}` : 'Awaiting a civilian SOS. The multiverse overview remains in its calm state.'}</p>
                </div>
                {focusedAlert && <span className={`alert-status-tag ${focusedAlert.status === 'RESOLVED' ? 'safe-text' : ''}`}>{focusedAlert.status}</span>}
              </div>

              <div className="crisis-view-switcher">
                {([
                  ['planet', 'VIEW PLANET'], ['system', 'VIEW STAR SYSTEM'],
                  ['universe', 'VIEW UNIVERSE'], ['overview', 'OVERVIEW'],
                ] as [MultiverseView, string][]).map(([mode, label]) => (
                  <button key={mode} className={focusMode === mode ? 'selected' : ''} onClick={() => setFocusMode(mode)}>{label}</button>
                ))}
              </div>

              {focusedAlert && selectedMission ? <>
                <div className="plan-summary-strip">
                  <span>ASSIGNED <b>{selectedMission.hero_name}</b></span>
                  <span>MISSION <b>{selectedMission.mission_id}</b></span>
                  <span>PROGRESS <b>{Math.round(selectedMission.progress_pct ?? 0)}%</b></span>
                  <span>ETA <b>{Math.max(1, Math.ceil((selectedMission.eta_seconds ?? 180) / 60))} MIN</b></span>
                </div>
                <div className="plan-columns">
                  <div className="plan-route">
                    <div className="eyebrow">STRUCTURED EVACUATION PLAN</div>
                    <div className="plan-endpoints"><div><small>CRISIS ORIGIN</small><strong>{selectedMission.source_zone}</strong></div><span>→</span><div><small>DESTINATION</small><strong>{selectedMission.destination_zone}</strong></div></div>
                    <p>{selectedMission.civilian_count.toLocaleString()} civilians · {HAZARD_LABELS[selectedMission.hazard_type] ?? selectedMission.hazard_type} · {selectedMission.route_mode.replaceAll('_', ' ')}</p>
                    <div className="route-manifest">
                      {selectedMission.segments.map((segment, index) => <div key={`${selectedMission.mission_id}-${index}`} className="manifest-segment">
                        <b>PHASE {segment.phase || 'DIRECT'} · {segment.status}</b>
                        <span>{segment.civilian_count.toLocaleString()} evacuees → {segment.planet_id}</span>
                        <small>{(segment.route ?? []).map((node, nodeIndex) => `${nodeIndex + 1}. ${node}`).join('  /  ')}</small>
                      </div>)}
                    </div>
                    {selectedMission.unmet_needs.length > 0 && <div className="plan-warning">UNMET NEEDS · {selectedMission.unmet_needs.map((item) => `${item.resource} ${item.shortfall}`).join(' · ')}</div>}
                  </div>
                  <div className="plan-control">
                    <div className="eyebrow">MISSION CONTROL</div>
                    <div className="plan-reasoning">{selectedMission.assignment_reasoning}</div>
                    <div className="plan-buttons">
                      {focusedAlert.status !== 'RESOLVED' && <button className="primary-button" onClick={() => void dispatchMission()}>CONFIRM / DISPATCH ORDER</button>}
                      <button className="secondary-compact" onClick={() => { setSelectedHeroId(selectedMission.hero_id); setReasoning(selectedMission.assignment_reasoning); }}>VIEW ASSIGNED HERO</button>
                      {focusedAlert.status === 'RESOLVED' && <span className="safe-text">EVACUATION COMPLETE · PLANET STABILIZED</span>}
                    </div>
                  </div>
                </div>
              </> : <div className="plan-awaiting">The next SOS will populate the complete source, destination, route, risk and assignment manifest here.</div>}
              {selectedPlanet && <div className="selected-planet-inline">
                <span>INSPECTED PLANET · {selectedPlanet.name} · {selectedPlanet.universe_id} / {selectedPlanet.star_system_id}</span>
                <b className={selectedPlanet.safety?.status === 'SAFE' ? 'safe-text' : selectedPlanet.safety?.status === 'UNSAFE' ? 'danger-text' : 'warning-text'}>
                  {selectedPlanet.safety?.status ?? 'VERIFYING'} · {selectedPlanet.safety?.score ?? 0}% VERIFIED
                </b>
              </div>}
            </article>

            <div className="director-kpi-row">
              <MiniMetric label="STABILITY" value={`${telemetry?.multiverse_stability_pct?.toFixed(1) ?? '—'}%`} />
              <MiniMetric label="STAGED" value={telemetry?.evacuees_staged ?? 0} tone="warning-text" />
              <MiniMetric label="SECURED" value={telemetry?.evacuees_secured ?? 0} tone="safe-text" />
              <MiniMetric label="ACTIVE CONVOYS" value={convoyCount} />
            </div>
          </div>
        </section>

        <aside className="director-sidebar">
          <article className="panel roster-panel">
            <div className="sidebar-panel-head"><div><div className="panel-title">Hero roster</div><div className="panel-subtitle">SEVEN ORIGINAL FIELD SPECIALISTS</div></div><b>07</b></div>
            <div className="roster-scroll">
              {heroes.map((hero) => (
                <button key={hero.id} className={`hero-row ${selectedHeroId === hero.id ? 'selected' : ''}`} onClick={() => {
                  setSelectedHeroId(hero.id);
                  const latest = [...missions].reverse().find((mission) => mission.hero_id === hero.id);
                  setReasoning(latest?.assignment_reasoning ?? `${hero.name} · ${hero.role}. Awaiting a compatible field assignment.`);
                }}>
                  <HeroAvatar hero={hero} className="hero-portrait" />
                  <span className="hero-row-copy">
                    <strong className="hero-name">{rosterDisplayName(hero)}</strong>
                    <small className="hero-detail">{hero.callsign ? `CALLSIGN ${hero.callsign} · ${hero.role}` : hero.role}</small>
                    <small className={`hero-status ${hero.active_task_count ? 'busy' : ''}`}>{hero.status}</small>
                  </span>
                  <span className="hero-load">{hero.active_task_count}<small>{taskLabel(hero.active_task_count)}</small></span>
                </button>
              ))}
              {!heroes.length && <div className="empty-state">SYNCING HERO ROSTER…</div>}
            </div>
          </article>

          <article className="panel reasoning-panel">
            <div className="panel-mini-head"><div className="eyebrow">AGENT REASONING</div><small>COMMAND INTELLIGENCE</small></div>
            <p className="reasoning-copy">{reasoning}</p>
            {selectedHero && <div className="reasoning-hero">{selectedHero.name} · {selectedHero.role}</div>}
          </article>

          <article className="panel command-feed-panel">
            <div className="panel-mini-head"><div className="eyebrow">COMMAND STATUS LOG</div><small>{connected ? 'LIVE STREAM' : 'REST SYNC'}</small></div>
            <div className="command-feed-list">
              {latestEvents.length ? latestEvents.map((event) => {
                const line = eventText(event);
                return <div key={event.id} className="command-feed-item"><i className={line.tone} /><span>{line.text}</span></div>;
              }) : <div className="empty-state">NO COMMAND EVENTS YET</div>}
            </div>
          </article>

          <article className="panel director-controls">
            <div className="panel-mini-head"><div className="eyebrow">SCENARIO CONTROLS</div><small>SIMULATION</small></div>
            <div className="director-control-grid">
              <button onClick={() => void runCommand('Safe zone collapse', () => api.whatIf('safe_planet_collapse'))}>SAFE ZONE COLLAPSE</button>
              <button onClick={() => void runCommand('Wormhole severed', () => api.whatIf('wormhole_severed'))}>WORMHOLE SEVERED</button>
              <button onClick={() => void runCommand('Capacity breach', () => api.whatIf('cascading_capacity_breach'))}>L4 CAPACITY BREACH</button>
              <button onClick={() => void runCommand('Transport hazard', () => api.hazard())}>SPAWN HAZARD</button>
              <button onClick={() => void runCommand('Burst SOS', () => api.burst(5))}>BURST FIVE SOS</button>
              <button className="danger-control" onClick={() => void runCommand('Reset multiverse', () => api.reset())}>RESET NETWORK</button>
            </div>
            <div className="control-feedback">{feedback}</div>
          </article>
        </aside>
      </main>

      <footer className="director-comms-footer">
        <div className="comms-footer-label"><i />TACTICAL COMMS</div>
        <IncomingCommsCall
          item={transmissions[0]}
          hero={transmissions[0]?.hero_id ? heroes.find((hero) => hero.id === transmissions[0].hero_id) : undefined}
          audioArmed={audioArmed}
          onAudioArmed={() => setAudioArmed(true)}
          onDismiss={() => setTransmissions((current) => current.slice(1))}
        />
        <span className="footer-connection">{connected ? 'COMMAND LINK STABLE' : 'POLLING FALLBACK ACTIVE'}</span>
      </footer>
    </div>
  );
}
