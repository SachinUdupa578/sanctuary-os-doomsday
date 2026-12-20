import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useCommandStream } from '../lib/useCommandStream';
import HeroAvatar from '../components/HeroAvatar';
import type { Hero, Mission } from '../types';

type Tab = 'orders' | 'tracking' | 'log';

function TrackingCanvas({ mission }: { mission: Mission | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const progress = Number(mission?.progress_pct ?? 0);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let frame = 0;
    let alive = true;
    const draw = () => {
      if (!alive) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
      if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
        canvas.width = Math.floor(width * ratio); canvas.height = Math.floor(height * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = 'rgba(47,111,87,.22)'; ctx.lineWidth = 1;
      for (let x = 10; x < width; x += 22) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
      for (let y = 10; y < height; y += 22) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
      const startX = 24, endX = width - 24, centerY = height * .56;
      const controlX = (startX + endX) / 2, controlY = centerY - 48;
      ctx.beginPath(); ctx.moveTo(startX, centerY); ctx.quadraticCurveTo(controlX, controlY, endX, centerY);
      ctx.strokeStyle = 'rgba(217,167,56,.38)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(startX, centerY); ctx.quadraticCurveTo(controlX, controlY, startX + (endX - startX) * progress / 100, centerY + (controlY - centerY) * Math.sin(Math.PI * progress / 200) * 2);
      ctx.strokeStyle = '#f0cc5c'; ctx.lineWidth = 2; ctx.shadowColor = '#d9a738'; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
      const t = progress / 100;
      const px = (1-t)*(1-t)*startX + 2*(1-t)*t*controlX + t*t*endX;
      const py = (1-t)*(1-t)*centerY + 2*(1-t)*t*controlY + t*t*centerY;
      ctx.beginPath(); ctx.arc(px, py, 5.2 + Math.sin(performance.now() / 260) * 1.1, 0, Math.PI * 2);
      ctx.fillStyle = '#e6f4ee'; ctx.shadowColor = '#f0cc5c'; ctx.shadowBlur = 15; ctx.fill(); ctx.shadowBlur = 0;
      ctx.font = '9px monospace'; ctx.fillStyle = '#91aa9e'; ctx.fillText('ORIGIN', startX, height - 10); ctx.textAlign = 'right'; ctx.fillText('SANCTUARY', endX, height - 10); ctx.textAlign = 'left';
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => { alive = false; cancelAnimationFrame(frame); };
  }, [progress, mission?.mission_id]);
  return <canvas ref={canvasRef} className="tracking-canvas" aria-label="Live convoy route progress" />;
}

export default function HeroPage() {
  const [tab, setTab] = useState<Tab>('orders');
  const [heroes, setHeroes] = useState<Hero[]>([]);
  const [selectedHero, setSelectedHero] = useState('tariq_zayn');
  const [pin, setPin] = useState('1234');
  const [loggedIn, setLoggedIn] = useState(false);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [feedback, setFeedback] = useState('Select a field identity to receive Director orders.');
  const [busyMission, setBusyMission] = useState<string | null>(null);
  const [trackingMissionId, setTrackingMissionId] = useState<string | null>(null);
  const [trackingMode, setTrackingMode] = useState<'1x' | '3x'>('1x');
  const seenEvents = useRef(new Set<number>());
  const lastResetId = useRef(0);
  const { events, connected, telemetry } = useCommandStream();
  const hero = heroes.find((item) => item.id === selectedHero);

  useEffect(() => { void api.heroes().then(setHeroes).catch(() => setFeedback('COMMAND SERVER UNAVAILABLE')); }, []);

  const refreshMissions = useCallback(async () => {
    if (!loggedIn) return;
    try {
      const result = await api.heroMissions(selectedHero);
      setMissions(result);
      setTrackingMissionId((current) => current && result.some((item) => item.mission_id === current)
        ? current : result.find((item) => item.status !== 'COMPLETE')?.mission_id ?? result[0]?.mission_id ?? null);
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'MISSION SYNC FAILED'); }
  }, [loggedIn, selectedHero]);

  useEffect(() => {
    if (!loggedIn) return;
    void refreshMissions();
    const interval = window.setInterval(() => void refreshMissions(), 1800);
    return () => window.clearInterval(interval);
  }, [loggedIn, refreshMissions]);

  useEffect(() => {
    const resetEvent = events.find((event) => event.type === 'MULTIVERSE_RESET');
    if (resetEvent && resetEvent.id !== lastResetId.current) {
      lastResetId.current = resetEvent.id; seenEvents.current.clear(); setMissions([]); setTrackingMissionId(null);
      setFeedback('NETWORK RESET · FIELD CHANNEL READY'); return;
    }
    if (!loggedIn) return;
    for (const event of events) {
      if (seenEvents.current.has(event.id)) continue;
      const mission = event.payload.mission as Mission | undefined;
      const eventHero = String(event.payload.hero_id ?? mission?.hero_id ?? '');
      if (eventHero !== selectedHero) continue;
      seenEvents.current.add(event.id);
      if (event.type === 'MISSION_DISPATCHED' && mission) {
        setMissions((current) => current.some((item) => item.mission_id === mission.mission_id)
          ? current.map((item) => item.mission_id === mission.mission_id ? mission : item) : [...current, mission]);
        setTrackingMissionId(mission.mission_id);
        setFeedback(`DIRECTOR ORDER RECEIVED · ${mission.mission_id}`);
      } else if (['CONVOY_PROGRESS','HERO_ORDER_ACKNOWLEDGED','EVACUEES_BOARDED','HERO_MISSION_COMPLETE'].includes(event.type) && mission) {
        setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? mission : item));
        if (event.type === 'HERO_MISSION_COMPLETE') setFeedback(`EVACUATION COMPLETE · ${mission.mission_id} · COMMAND NOTIFIED`);
      }
    }
  }, [events, loggedIn, selectedHero]);

  const login = () => {
    if (pin !== '1234') { setFeedback('ACCESS DENIED · DEMO PIN IS 1234'); return; }
    setLoggedIn(true); setFeedback(`IDENTITY VERIFIED · ${hero?.name ?? selectedHero} CHANNEL OPEN`);
  };

  const runMissionAction = async (mission: Mission, action: 'acknowledge' | 'accept' | 'boarded' | 'complete') => {
    setBusyMission(mission.mission_id);
    try {
      const updated = action === 'acknowledge' ? await api.acknowledge(selectedHero, mission.mission_id)
        : action === 'accept' ? await api.accept(selectedHero, mission.mission_id)
          : action === 'boarded' ? await api.boarded(selectedHero, mission.mission_id)
            : (await api.complete(selectedHero, mission.mission_id)).mission as Mission;
      setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? updated : item));
      setFeedback(action === 'acknowledge' ? 'ORDER ACKNOWLEDGED · STANDING BY TO LAUNCH'
        : action === 'accept' ? 'EVACUATION EN ROUTE · LIVE TRACKING STARTED'
          : action === 'boarded' ? 'EVACUEES BOARDED · RETURN CORRIDOR CONFIRMED'
            : 'EVACUATION COMPLETE · DIRECTOR NOTIFIED');
      if (action === 'accept') setTab('tracking');
      await refreshMissions();
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'MISSION COMMAND FAILED'); }
    finally { setBusyMission(null); }
  };

  const changeTrackingSpeed = async (mission: Mission, mode: '1x' | '3x' | 'jump') => {
    setBusyMission(mission.mission_id);
    try {
      const updated = await api.trackingSpeed(selectedHero, mission.mission_id, mode);
      setMissions((current) => current.map((item) => item.mission_id === mission.mission_id ? updated : item));
      if (mode !== 'jump') setTrackingMode(mode);
      setFeedback(mode === 'jump' ? 'DEMO TIME JUMP · PROGRESS ADVANCED 25%' : `TRACKING SIMULATION SPEED · ${mode.toUpperCase()}`);
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'TRACKING SPEED FAILED'); }
    finally { setBusyMission(null); }
  };

  const pingCommand = async () => {
    try { await api.statusPing(selectedHero, 'Field status nominal. Route and communications checked.'); setFeedback('STATUS PING SENT TO COMMAND'); }
    catch (error) { setFeedback(error instanceof Error ? error.message : 'STATUS PING FAILED'); }
  };

  const activeMissions = useMemo(() => [...missions].sort((a, b) => b.created_at.localeCompare(a.created_at)), [missions]);
  const trackingMission = missions.find((mission) => mission.mission_id === trackingMissionId) ?? activeMissions.find((mission) => mission.status !== 'COMPLETE') ?? activeMissions[0] ?? null;

  return <div className="mobile-app-shell hero-app">
    <main className="mobile-app-screen">
      <div className="mobile-topline"><div className="mobile-logo">SANCTUARY OS<small>FIELD OPERATIONS TERMINAL</small></div><span className={`status-chip ${connected ? '' : 'warning'}`}><i className="pulse" />{connected ? 'LIVE LINK' : 'POLLING'}</span></div>
      <div className="section-overline">RESPONSE / FIELD CHANNEL</div>
      <h1>HERO <em>COMMAND.</em><br />MISSION READY.</h1>
      <p className="mobile-intro">Receive Director orders, acknowledge the assignment, launch the rescue convoy and confirm each evacuation milestone.</p>

      {!loggedIn ? <section className="mobile-card">
        <h2>FIELD IDENTITY</h2>
        <div className="hero-select-grid">{heroes.map((item) => <button key={item.id} className={`hero-select-card ${selectedHero === item.id ? 'selected' : ''}`} onClick={() => setSelectedHero(item.id)}><HeroAvatar hero={item} className="hero-select-avatar" /><strong>{item.name}</strong><small>{item.role}</small></button>)}</div>
        <label className="form-label" htmlFor="hero-pin">Demonstration PIN</label>
        <input id="hero-pin" className="tactical-input" value={pin} onChange={(event) => setPin(event.target.value)} inputMode="numeric" type="password" />
        <button className="primary-button full-width" onClick={login}>AUTHENTICATE FIELD IDENTITY →</button>
      </section> : <>
        <section className="mobile-card hero-profile-card"><div className="assigned-hero-card"><HeroAvatar hero={hero!} size={54} /><div><small>AUTHENTICATED FIELD SPECIALIST</small><strong>{hero?.name}</strong><span>{hero?.callsign ? `${hero.callsign} · ` : ''}{hero?.role}</span></div></div><select className="tactical-select" value={selectedHero} onChange={(event) => { setSelectedHero(event.target.value); setMissions([]); seenEvents.current.clear(); }} aria-label="Switch field hero">{heroes.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select><button className="ghost-button" onClick={() => { setLoggedIn(false); setMissions([]); }}>SWITCH / LOG OUT</button></section>

        {tab === 'orders' && <section className="mobile-card">
          <div className="mobile-section-heading"><h2>DIRECTOR'S ORDERS</h2><span className="safe-zone-tag">{missions.filter((mission) => mission.status !== 'COMPLETE').length} ACTIVE</span></div>
          {activeMissions.length === 0 ? <div className="empty-state">NO DISPATCHED ORDERS YET.<br />STANDBY FOR THE DIRECTOR TO RELEASE AN ASSIGNMENT.</div> : activeMissions.map((mission) => <article className="mission-tile" key={mission.mission_id}>
            <div className="eyebrow">ORDER {mission.mission_id} · {mission.status}</div><h3>{mission.source_zone}</h3>
            <p><b>THREAT</b> {mission.hazard_type.replaceAll('_', ' ')} · <b>PRIORITY</b> {mission.severity ?? 'HIGH'}</p>
            <p><b>DESTINATION</b> {mission.destination_zone} · {mission.destination_universe ?? 'Verified Safe Zone'}</p>
            <p>{mission.routed_count.toLocaleString()} civilians · {mission.route_mode.replaceAll('_', ' ')}</p>
            <p>{mission.assignment_reasoning}</p>
            <div className="route-manifest">{mission.segments.map((segment, index) => <div className="manifest-segment" key={`${segment.planet_id}-${index}`}><b>PHASE {segment.phase} · {segment.status}</b><span>{segment.civilian_count} evacuees → {segment.planet_id}</span><small>{(segment.route ?? []).join('  →  ')}</small></div>)}</div>
            {mission.unmet_needs.length > 0 && <div className="mobile-alert error">UNMET NEEDS · {mission.unmet_needs.map((item) => `${item.resource}: ${item.shortfall}`).join(' · ')}</div>}
            <div className="mission-actions">
              {!mission.acknowledged && <button className="secondary-compact" disabled={busyMission === mission.mission_id} onClick={() => void runMissionAction(mission, 'acknowledge')}>ACKNOWLEDGE ORDER</button>}
              {!mission.accepted && <button className="primary-button" disabled={busyMission === mission.mission_id} onClick={() => void runMissionAction(mission, 'accept')}>START EVACUATION / EN ROUTE</button>}
              {mission.accepted && !mission.boarded && <button className="secondary-compact" disabled={busyMission === mission.mission_id} onClick={() => void runMissionAction(mission, 'boarded')}>MARK EVACUEES BOARDED</button>}
              {mission.accepted && mission.boarded && mission.status !== 'COMPLETE' && <button className="primary-button" disabled={busyMission === mission.mission_id} onClick={() => void runMissionAction(mission, 'complete')}>COMPLETE EVACUATION</button>}
              {mission.status === 'COMPLETE' && <span className="safe-zone-tag">EVACUATION COMPLETE</span>}
              <button className="ghost-button" onClick={() => { setTrackingMissionId(mission.mission_id); setTab('tracking'); }}>OPEN LIVE TRACKING</button>
            </div>
          </article>)}
        </section>}

        {tab === 'tracking' && <section className="mobile-card">
          <h2>LIVE TRANSPORT TRACKING</h2>
          {!trackingMission ? <div className="empty-state">NO ACTIVE CONVOY TO TRACK.</div> : <>
            <div className="ticket-id">{trackingMission.mission_id} · {trackingMission.source_zone}</div>
            <TrackingCanvas mission={trackingMission} />
            <div className="progress-head"><span>CONVOY PROGRESS</span><b>{Math.round(trackingMission.progress_pct ?? 0)}%</b></div>
            <div className="progress-track"><span style={{ width: `${Math.min(100, trackingMission.progress_pct ?? 0)}%` }} /></div>
            <div className="mobile-route-metrics"><span>ETA <b>{Math.max(0, Math.ceil((trackingMission.eta_seconds ?? 0) / 60))} MIN</b></span><span>ROUTE <b>{trackingMission.segments[0]?.route?.length ?? 0} NODES</b></span><span>CORRIDOR <b>MONITORED</b></span></div>
            <p className="micro muted">{trackingMission.source_zone} → {trackingMission.destination_zone} · {trackingMission.destination_universe ?? 'Dedicated sanctuary'}</p>
            <div className="tracking-speed-control"><button className={trackingMode === '1x' ? 'selected' : ''} onClick={() => void changeTrackingSpeed(trackingMission, '1x')}>1X</button><button className={trackingMode === '3x' ? 'selected' : ''} onClick={() => void changeTrackingSpeed(trackingMission, '3x')}>3X</button><button onClick={() => void changeTrackingSpeed(trackingMission, 'jump')}>JUMP +25%</button></div>
          </>}
        </section>}

        {tab === 'log' && <section className="mobile-card">
          <div className="mobile-section-heading"><h2>MISSION LOG</h2><button className="ghost-button" onClick={() => void pingCommand()}>STATUS PING ↗</button></div>
          {activeMissions.length ? activeMissions.map((mission) => <div className="mission-tile" key={mission.mission_id}><div className="eyebrow">{mission.mission_id} · {mission.status}</div><strong>{mission.source_zone} → {mission.destination_zone}</strong><p>{mission.hazard_type.replaceAll('_', ' ')} · {mission.routed_count} civilians · {Math.round(mission.progress_pct ?? 0)}% progress</p></div>) : <div className="empty-state">NO FIELD LOG ENTRIES YET.</div>}
          <button className="primary-button full-width" onClick={() => void pingCommand()}>REPORT FIELD STATUS TO COMMAND</button>
        </section>}
      </>}
      <div className="mobile-alert">{feedback}</div>
      <div className="mobile-page-footer"><a href="/">DIRECTOR COMMAND ↗</a><span>{telemetry?.active_crisis_level ?? 'L1'} · FIELD LINK</span></div>
    </main>
    <nav className="mobile-tabbar" aria-label="Hero app navigation">
      {([['orders','ORDERS','DIRECTOR'],['tracking','TRACKING','LIVE CONVOY'],['log','MISSION LOG','FIELD REPORTS']] as [Tab,string,string][]).map(([value,label,sub]) => <button key={value} className={`mobile-tab ${tab === value ? 'active' : ''}`} onClick={() => setTab(value)}><strong>{label}</strong><small>{sub}</small></button>)}
    </nav>
  </div>;
}
