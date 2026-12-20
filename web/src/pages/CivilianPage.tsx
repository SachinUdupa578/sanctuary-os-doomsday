import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useCommandStream } from '../lib/useCommandStream';
import HeroAvatar from '../components/HeroAvatar';
import type { Hero, Mission } from '../types';

interface UniverseOption { id: string; name: string; dedicated_safe_zone?: boolean; safe_zone_label?: string | null }
interface Locations {
  star_systems: { id: string; name: string; planets: { id: string; name: string; state: string }[] }[];
}
type Tab = 'sos' | 'route' | 'status';

const HAZARD_OPTIONS = [
  ['QUANTUM_STORM', 'Storm / electromagnetic surge'], ['RADIATION_FLARE', 'Radiation flare'],
  ['PLASMA_SURGE', 'Plasma surge'], ['VOID_RIFT', 'Dimensional rift / incursion'],
  ['THERMAL_COLLAPSE', 'Volcanic / thermal collapse'], ['SEISMIC_WARNING', 'Seismic instability'],
  ['ASTEROID_BARRAGE', 'Orbital debris / meteor impact'], ['BIO_HAZARD', 'Bio-hazard / toxic contamination'],
];

function statusFromEvents(events: ReturnType<typeof useCommandStream>['events'], mission: Mission | null): string {
  if (!mission) return 'SENT';
  const relevant = events.filter((event) => event.payload.mission_id === mission.mission_id ||
    (event.payload.mission as Mission | undefined)?.mission_id === mission.mission_id ||
    (event.payload.alert as { alert_id?: string } | undefined)?.alert_id === mission.alert_id);
  if (relevant.some((event) => event.type === 'HERO_MISSION_COMPLETE')) return 'SAFE';
  if (relevant.some((event) => event.type === 'CONVOY_PROGRESS' && event.payload.status === 'IN_PROGRESS')) return 'RESCUE EN ROUTE';
  if (relevant.some((event) => event.type === 'MISSION_DISPATCHED')) return 'HERO DISPATCHED';
  if (relevant.some((event) => event.type === 'HERO_ASSIGNED')) return 'RECEIVED BY COMMAND';
  return mission.status === 'COMPLETE' ? 'SAFE' : 'RECEIVED BY COMMAND';
}

export default function CivilianPage() {
  const [tab, setTab] = useState<Tab>('sos');
  const [universes, setUniverses] = useState<UniverseOption[]>([]);
  const [universeId, setUniverseId] = useState('Nexus-Prime');
  const [locations, setLocations] = useState<Locations | null>(null);
  const [systemId, setSystemId] = useState('');
  const [planetId, setPlanetId] = useState('');
  const [civilianCount, setCivilianCount] = useState(85);
  const [hazard, setHazard] = useState('QUANTUM_STORM');
  const [severity, setSeverity] = useState('HIGH');
  const [callerGender, setCallerGender] = useState<'Male' | 'Female'>('Female');
  const [customNotes, setCustomNotes] = useState('');
  const [guestId, setGuestId] = useState('');
  const [entered, setEntered] = useState(false);
  const [mission, setMission] = useState<Mission | null>(null);
  const [heroes, setHeroes] = useState<Hero[]>([]);
  const [feedback, setFeedback] = useState('Open a guest session to connect with the evacuation network.');
  const [sending, setSending] = useState(false);
  const { events, connected, telemetry } = useCommandStream();
  const lastResetId = useRef(0);

  useEffect(() => {
    void api.options().then(setUniverses).catch(() => setFeedback('COMMAND SERVER UNAVAILABLE'));
    void api.heroes().then(setHeroes).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!universeId) return;
    let active = true;
    void api.locations(universeId).then((result) => {
      if (!active) return;
      setLocations(result);
      const first = result.star_systems[0];
      setSystemId(first?.id ?? '');
      setPlanetId(first?.planets[0]?.id ?? '');
    }).catch(() => { if (active) setFeedback('UNIVERSE COORDINATES COULD NOT BE LOADED'); });
    return () => { active = false; };
  }, [universeId]);

  const selectedSystem = useMemo(() => locations?.star_systems.find((system) => system.id === systemId), [locations, systemId]);
  const selectedPlanet = selectedSystem?.planets.find((planet) => planet.id === planetId);
  const assignedHero = mission ? heroes.find((hero) => hero.id === mission.hero_id) : undefined;
  const ticketStatus = statusFromEvents(events, mission);
  const firstSegment = mission?.segments[0];
  const phaseTwoRoute = firstSegment?.phase2_segments?.flatMap((segment) => segment.route ?? []) ?? [];
  const permanentRoute = phaseTwoRoute.length ? phaseTwoRoute : (firstSegment?.route ?? []);

  useEffect(() => {
    const resetEvent = events.find((event) => event.type === 'MULTIVERSE_RESET');
    if (resetEvent && resetEvent.id !== lastResetId.current) {
      lastResetId.current = resetEvent.id;
      setGuestId(''); setEntered(false); setMission(null); setTab('sos');
      setFeedback('NETWORK RESET · OPEN A NEW GUEST SESSION');
      return;
    }
    if (!mission) return;
    const matching = [...events].reverse().find((event) =>
      event.payload.mission_id === mission.mission_id ||
      (event.payload.mission as Mission | undefined)?.mission_id === mission.mission_id);
    const updated = matching?.payload.mission as Mission | undefined;
    if (updated) setMission((current) => current?.mission_id === updated.mission_id ? updated : current);
    if (matching?.type === 'PHASE2_TRIGGERED') setFeedback('PHASE 2 RELOCATION LAUNCHED · PERMANENT SAFE ZONE ROUTE');
    else if (matching?.type === 'HERO_MISSION_COMPLETE') setFeedback('EVACUATION COMPLETE · SHELTER RECEIPT CONFIRMED');
    else if (matching?.type === 'CONVOY_PROGRESS') setFeedback('RESCUE MOVEMENT CONFIRMED · TRACKER SYNCHRONIZED');
  }, [events, mission?.mission_id]);

  const createGuest = async () => {
    try {
      const result = await api.guestLogin('Sanctuary Guest');
      setGuestId(result.guest_id); setEntered(true); setMission(null); setFeedback('GUEST SESSION OPEN · SECURE SOS CHANNEL READY');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'GUEST SESSION FAILED'); }
  };

  const sendSos = async () => {
    if (!guestId || !planetId) return;
    setSending(true); setFeedback('TRANSMITTING DISTRESS SIGNAL…');
    try {
      const result = await api.alert({ guest_id: guestId, source_planet_id: planetId,
        civilian_count: civilianCount, hazard_type: hazard, severity, custom_notes: customNotes, caller_gender: callerGender });
      setMission(result.mission as Mission); setTab('status');
      setFeedback(`SOS RECEIVED · ${result.mission.hero_name} ASSIGNED · ${result.crisis_level}`);
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'DISTRESS TRANSMISSION FAILED'); }
    finally { setSending(false); }
  };

  const stageLabel = ['SENT', 'RECEIVED BY COMMAND', 'HERO DISPATCHED', 'RESCUE EN ROUTE', 'SAFE'];
  const activeStage = ticketStatus === 'SAFE' ? 4 : ticketStatus === 'RESCUE EN ROUTE' ? 3
    : ticketStatus === 'HERO DISPATCHED' ? 2 : ticketStatus === 'RECEIVED BY COMMAND' ? 1 : 0;
  const destinationUniverse = mission?.destination_universe || firstSegment?.required_final_universe_id || 'Pending route calculation';

  return <div className="mobile-app-shell civilian-app">
    <main className="mobile-app-screen">
      <div className="mobile-topline">
        <div className="mobile-logo">SANCTUARY OS<small>CIVILIAN EVACUATION NETWORK</small></div>
        <span className={`status-chip ${connected ? '' : 'warning'}`}><i className="pulse" />{connected ? 'LIVE LINK' : 'POLLING'}</span>
      </div>
      <div className="section-overline">CIVILIAN SECURE ACCESS</div>
      <h1>YOUR REALITY.<br /><em>YOUR SANCTUARY.</em></h1>
      <p className="mobile-intro">Send an SOS, follow the evacuation route and receive live command updates from your assigned field team.</p>

      {!entered ? <section className="mobile-card">
        <h2>GUEST ACCESS</h2>
        <p className="mobile-intro">No account required. Each browser tab receives its own secure guest ticket.</p>
        <button className="primary-button full-width" onClick={() => void createGuest()}>ENTER AS GUEST →</button>
      </section> : <>
        <section className="mobile-card guest-session-card">
          <div className="guest-session-top"><div><div className="eyebrow">ACTIVE GUEST SESSION</div><strong>{guestId}</strong></div>
            <button className="ghost-button" onClick={() => void createGuest()}>NEW SESSION</button></div>
        </section>

        {tab === 'sos' && <section className="mobile-card">
          <h2>SEND DISTRESS SIGNAL</h2>
          <div className="form-grid">
            <div><label className="form-label" htmlFor="universe">Affected universe</label><select id="universe" className="tactical-select" value={universeId} onChange={(event) => setUniverseId(event.target.value)}>{universes.map((universe) => <option value={universe.id} key={universe.id}>{universe.name}{universe.dedicated_safe_zone ? ' · SAFE ZONE' : ''}</option>)}</select></div>
            <div><label className="form-label" htmlFor="system">Star system</label><select id="system" className="tactical-select" value={systemId} onChange={(event) => { const next = locations?.star_systems.find((system) => system.id === event.target.value); setSystemId(event.target.value); setPlanetId(next?.planets[0]?.id ?? ''); }}>{locations?.star_systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}</select></div>
            <div className="full-span"><label className="form-label" htmlFor="planet">Affected planet</label><select id="planet" className="tactical-select" value={planetId} onChange={(event) => setPlanetId(event.target.value)}>{selectedSystem?.planets.map((planet) => <option key={planet.id} value={planet.id}>{planet.name} · {planet.state}</option>)}</select></div>
            <div><label className="form-label" htmlFor="count">Civilian count</label><input id="count" className="tactical-input" type="number" min={1} max={10000} value={civilianCount} onChange={(event) => setCivilianCount(Math.max(1, Math.min(10000, Number(event.target.value) || 1)))} /></div>
            <div><label className="form-label" htmlFor="severity">Severity</label><select id="severity" className="tactical-select" value={severity} onChange={(event) => setSeverity(event.target.value)}><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option></select></div>
            <div><label className="form-label" htmlFor="caller-gender">Caller voice profile</label><select id="caller-gender" className="tactical-select" value={callerGender} onChange={(event) => setCallerGender(event.target.value as 'Male' | 'Female')}><option value="Female">Female caller</option><option value="Male">Male caller</option></select></div>
            <div className="full-span"><label className="form-label" htmlFor="hazard">Crisis type</label><select id="hazard" className="tactical-select" value={hazard} onChange={(event) => setHazard(event.target.value)}>{HAZARD_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
            <div className="full-span"><label className="form-label" htmlFor="notes">Additional details (optional)</label><textarea id="notes" className="tactical-input" rows={3} maxLength={240} value={customNotes} onChange={(event) => setCustomNotes(event.target.value)} placeholder="Injuries, blocked docks, immediate danger…" /></div>
          </div>
          <button className="primary-button full-width" disabled={sending || !planetId} onClick={() => void sendSos()}>{sending ? 'TRANSMITTING…' : 'SEND SOS TO COMMAND →'}</button>
          {mission && <div className="mobile-alert success">SOS {mission.alert_id} recorded. Command assignment: {mission.hero_name}.</div>}
        </section>}

        {tab === 'route' && <section className="mobile-card">
          <div className="mobile-section-heading"><h2>YOUR ROUTE PLAN</h2>{mission && <span className="safe-zone-tag">{destinationUniverse}</span>}</div>
          {!mission ? <div className="empty-state">YOUR ROUTE WILL APPEAR HERE AFTER COMMAND RECEIVES YOUR SOS.</div> : <>
            <div className="plan-endpoints mobile-plan-endpoints"><div><small>FROM CRISIS PLANET</small><strong>{mission.source_zone}</strong></div><span>→</span><div><small>TO DEDICATED SAFE ZONE</small><strong>{mission.destination_zone}</strong></div></div>
            <div className="mobile-route-metrics"><span>ETA <b>{Math.max(1, Math.ceil((mission.eta_seconds ?? 180) / 60))} MIN</b></span><span>PRIORITY <b>{mission.severity ?? severity}</b></span><span>ROUTED <b>{mission.routed_count}</b></span></div>
            <div className="route-step"><i>1</i><div><strong>CRISIS COLLECTION POINT</strong><small>{mission.source_zone} · {mission.hazard_type.replaceAll('_', ' ')}</small></div></div>
            <div className="route-step"><i>2</i><div><strong>BOARDING / RELAY CORRIDOR</strong><small>{mission.route_notes || 'Verified route relay'}</small></div></div>
            {permanentRoute.map((node, index) => <div className="route-step" key={`${node}-${index}`}><i>{index + 3}</i><div><strong>{index === permanentRoute.length - 1 ? 'SHELTER ARRIVAL' : 'SAFE ROUTE NODE'}</strong><small>{node}</small></div></div>)}
            <div className="route-step"><i>✓</i><div><strong>DEDICATED SANCTUARY RECEIPT</strong><small>{destinationUniverse} · follow local shelter staff and remain inside the shielded sector.</small></div></div>
            {mission.unmet_needs.length > 0 && <div className="mobile-alert error">CAPACITY WARNING · {mission.unmet_needs.map((item) => `${item.resource} short ${item.shortfall}`).join(' · ')}</div>}
          </>}
        </section>}

        {tab === 'status' && <>
          <section className="mobile-card">
            <div className="mobile-section-heading"><h2>LIVE RESCUE STATUS</h2><span className={`status-chip ${ticketStatus === 'SAFE' ? '' : 'warning'}`}>{ticketStatus}</span></div>
            {!mission ? <div className="empty-state">NO ACTIVE SOS TICKET. SEND AN ALERT TO START TRACKING.</div> : <>
              <div className="ticket-id">{mission.alert_id} · {mission.mission_id}</div>
              <div className="ticket-timeline">{stageLabel.map((label, index) => <div className={`ticket-stage ${index <= activeStage ? 'reached' : ''}`} key={label}><i />{label}</div>)}</div>
              <div className="assigned-hero-card">{assignedHero && <HeroAvatar hero={assignedHero} size={48} />}<div><small>ASSIGNED FIELD SPECIALIST</small><strong>{mission.hero_name}</strong><span>{assignedHero?.role ?? 'Rescue operations'}</span></div></div>
              <div className="progress-track"><span style={{ width: `${Math.max(0, Math.min(100, mission.progress_pct ?? 0))}%` }} /></div>
              <div className="mobile-route-metrics"><span>CONVOY <b>{Math.round(mission.progress_pct ?? 0)}%</b></span><span>ETA <b>{Math.max(0, Math.ceil((mission.eta_seconds ?? 0) / 60))} MIN</b></span><span>SHELTER <b>{destinationUniverse}</b></span></div>
            </>}
          </section>
          <section className="mobile-card">
            <h2>EMERGENCY CHECKLIST</h2>
            <div className="mobile-checklist"><label><input type="checkbox" /> Move away from exposed windows and damaged structures.</label><label><input type="checkbox" /> Keep emergency supplies and identification ready.</label><label><input type="checkbox" /> Follow the assigned hero and marked boarding corridor.</label><label><input type="checkbox" /> Confirm arrival with sanctuary shelter staff.</label></div>
            <div className="shelter-capacity-readout"><span>SANCTUARY NETWORK UTILIZATION</span><b>{telemetry?.avg_shelter_utilization_pct?.toFixed(1) ?? '—'}%</b></div>
            <div className="progress-track"><span style={{ width: `${Math.min(100, telemetry?.avg_shelter_utilization_pct ?? 0)}%` }} /></div>
          </section>
        </>}
      </>}
      <div className={`mobile-alert ${feedback.includes('FAILED') || feedback.includes('UNAVAILABLE') ? 'error' : ''}`}>{feedback}</div>
      <div className="mobile-page-footer"><a href="/">DIRECTOR COMMAND ↗</a><span>{telemetry?.active_crisis_level ?? 'L1'} · SECURE LINK</span></div>
    </main>
    <nav className="mobile-tabbar" aria-label="Civilian app navigation">
      {([['sos','SOS','SEND ALERT'],['route','ROUTE PLAN','EVACUATION'],['status','STATUS','LIVE UPDATES']] as [Tab,string,string][]).map(([value,label,sub]) => <button key={value} className={`mobile-tab ${tab === value ? 'active' : ''}`} onClick={() => setTab(value)}><strong>{label}</strong><small>{sub}</small></button>)}
    </nav>
  </div>;
}
