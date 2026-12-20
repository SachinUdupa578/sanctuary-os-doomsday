import { useState } from 'react';
import type { BriefingRequest, CommsEventType, Hero } from '../types';

interface Props { heroes: Hero[]; onFire: (request: BriefingRequest) => void }

export default function TestCommsPanel({ heroes, onFire }: Props) {
  const [open, setOpen] = useState(false);
  const [heroId, setHeroId] = useState('tariq_zayn');
  const [eventType, setEventType] = useState<CommsEventType>('evacuation_order');
  const [source, setSource] = useState('Sector 4 / East Transit District');
  const [destination, setDestination] = useState('Safe Zone East / Central Haven');
  const [threat, setThreat] = useState('QUANTUM_STORM');
  const [count, setCount] = useState(240);
  const [notes, setNotes] = useState('Phase 1 staging is ready. Phase 2 relocation will begin once the assigned unit is clear.');

  const fire = () => onFire({
    hero_id: heroId,
    event_type: eventType,
    source_zone: source,
    destination_zone: destination,
    threat_type: threat,
    evacuee_count: count,
    route_notes: 'Corridor 2, then the verified northern hyperlane',
    eta: 'four minutes',
    priority: 'high priority',
    assigned_units: heroes.find((hero) => hero.id === heroId)?.name ?? heroId,
    custom_notes: notes,
  });

  return (
    <article className="panel test-comms-panel">
      <div className="panel-header">
        <div><div className="panel-title">Test Comms</div><div className="panel-subtitle">SYNTHETIC RADIO TRAFFIC · ALL SEVEN HERO VOICES</div></div>
        <button className="mini-button" onClick={() => setOpen((value) => !value)}>{open ? 'CLOSE TEST' : 'OPEN TEST'}</button>
      </div>
      {open && <div className="test-comms-form">
        <label>Hero<select className="tactical-select" value={heroId} onChange={(event) => setHeroId(event.target.value)}>
          {heroes.map((hero) => <option value={hero.id} key={hero.id}>{hero.name}{hero.callsign && !hero.name.toLowerCase().includes('callsign:') ? ` · ${hero.callsign}` : ''}</option>)}
        </select></label>
        <label>Transmission type<select className="tactical-select" value={eventType} onChange={(event) => setEventType(event.target.value as CommsEventType)}>
          <option value="evacuation_order">Evacuation Order</option>
          <option value="status_update">Status Update</option>
          <option value="mission_complete">Mission Complete</option>
        </select></label>
        <label>Source zone<input className="tactical-input" value={source} onChange={(event) => setSource(event.target.value)} /></label>
        <label>Destination safe zone<input className="tactical-input" value={destination} onChange={(event) => setDestination(event.target.value)} /></label>
        <label>Threat<select className="tactical-select" value={threat} onChange={(event) => setThreat(event.target.value)}>
          <option value="QUANTUM_STORM">Quantum Storm</option>
          <option value="ASTEROID_BARRAGE">Asteroid Barrage</option>
          <option value="RADIATION_FLARE">Radiation Flare</option>
          <option value="VOID_RIFT">Void Rift</option>
        </select></label>
        <label>Evacuees<input className="tactical-input" type="number" min={0} max={100000} value={count} onChange={(event) => setCount(Math.max(0, Math.min(100000, Number(event.target.value))))} /></label>
        <label className="test-comms-notes">Additional context<input className="tactical-input" value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
        <button className="primary-button test-comms-fire" onClick={fire} disabled={!heroes.length || !source.trim() || !destination.trim()}>TRIGGER INCOMING TRANSMISSION →</button>
      </div>}
      {!open && <p className="test-comms-help">Open the test console to choose a hero, change the incident details, and hear a live generated briefing without creating a real evacuation.</p>}
    </article>
  );
}
