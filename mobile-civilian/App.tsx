import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { StatusBar } from 'expo-status-bar';
import { apiRequest, API_BASE_URL, setServerAddress } from './src/api';
import { theme } from './src/theme';
import { useCommandStream } from './src/useCommandStream';

type Option = { id: string; name: string };
type Locations = { star_systems: { id: string; name: string; planets: { id: string; name: string; state: string }[] }[] };
type Mission = { mission_id: string; hero_name: string; route_mode: string; hazard_type: string; civilian_count: number; routed_count: number; assignment_reasoning: string; phase_order: number[]; segments: { planet_id: string; civilian_count: number; status: string; route: string[]; phase?: number }[]; unmet_needs: { resource: string; shortfall: number }[]; source_zone?: string; destination_zone?: string; status?: string; progress_pct?: number; eta_seconds?: number; accepted?: boolean };

const hazards = ['QUANTUM_STORM', 'RADIATION_FLARE', 'PLASMA_SURGE', 'VOID_RIFT', 'THERMAL_COLLAPSE', 'SEISMIC_WARNING', 'ASTEROID_BARRAGE', 'BIO_HAZARD'];

export default function App() {
  const [universes, setUniverses] = useState<Option[]>([]);
  const [universeId, setUniverseId] = useState('Nexus-Prime');
  const [locations, setLocations] = useState<Locations | null>(null);
  const [systemId, setSystemId] = useState('');
  const [planetId, setPlanetId] = useState('');
  const [count, setCount] = useState('85');
  const [customNotes, setCustomNotes] = useState('');
  const [hazard, setHazard] = useState(hazards[0]);
  const [callerGender, setCallerGender] = useState<'Male' | 'Female'>('Female');
  const [severity, setSeverity] = useState('HIGH');
  const [guestId, setGuestId] = useState('');
  const [mission, setMission] = useState<Mission | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Enter as guest to open a secure SANCTUARY COMMAND channel.');
  const { connected, events, telemetry } = useCommandStream('civilian');
  const [serverDraft, setServerDraft] = useState(API_BASE_URL);
  const [activeTab, setActiveTab] = useState<'sos' | 'route' | 'alerts'>('sos');
  const [networkRevision, setNetworkRevision] = useState(0);
  const lastResetId = useRef(0);

  useEffect(() => { let active = true; void apiRequest<Option[]>('/api/universe-options').then((items) => { if (active) setUniverses(items); }).catch((error) => { if (active) setMessage(error.message); }); return () => { active = false; }; }, [networkRevision]);
  useEffect(() => {
    let active = true;
    void apiRequest<Locations>(`/api/universes/${encodeURIComponent(universeId)}/locations`).then((result) => {
      if (!active) return;
      setLocations(result);
      setSystemId(result.star_systems[0]?.id ?? '');
      setPlanetId(result.star_systems[0]?.planets[0]?.id ?? '');
    }).catch((error) => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [universeId, networkRevision]);
  const selectedSystem = useMemo(() => locations?.star_systems.find((item) => item.id === systemId), [locations, systemId]);

  useEffect(() => {
    const resetEvent = events.find((event) => event.type === 'MULTIVERSE_RESET');
    if (resetEvent && resetEvent.id !== lastResetId.current) {
      lastResetId.current = resetEvent.id;
      setGuestId(''); setMission(null);
      setMessage('MULTIVERSE RESET · ENTER AS GUEST TO OPEN A NEW SESSION');
      return;
    }
    if (!mission) return;
    const changed = events.some((event) => event.payload.mission_id === mission.mission_id && event.type === 'PHASE2_TRIGGERED');
    if (changed) setMessage('PHASE 2 RELOCATION DISPATCHED · PERMANENT SANCTUARY ROUTE');
  }, [events, mission?.mission_id]);

  const guestLogin = async () => {
    try {
      const response = await apiRequest<{ guest_id: string }>('/api/guest/login', { method: 'POST', body: JSON.stringify({ display_name: 'Mobile Guest' }) });
      setGuestId(response.guest_id);
      setMission(null);
      setMessage(`GUEST SESSION OPEN · ${response.guest_id}`);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'GUEST LOGIN FAILED'); }
  };

  const sendSos = async () => {
    if (!guestId || !planetId) return;
    setBusy(true);
    setMessage('TRANSMITTING SOS TO DIRECTOR HALE…');
    try {
      const response = await apiRequest<{ mission: Mission; crisis_level: string }>('/api/alerts', {
        method: 'POST', body: JSON.stringify({ guest_id: guestId, source_planet_id: planetId,
          civilian_count: Math.max(1, Number(count) || 1), hazard_type: hazard, severity, caller_gender: callerGender, custom_notes: customNotes.trim() }),
      });
      setMission(response.mission);
      setMessage(`SOS ACCEPTED · ${response.mission.hero_name} ASSIGNED · ${response.crisis_level}`);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'SOS FAILED'); }
    finally { setBusy(false); }
  };

  const phaseLabel = (phase: number) => phase === 1 ? 'PHASE 1 · NEAREST SAFE STAGING' : phase === 2 ? 'PHASE 2 · PERMANENT RELOCATION' : 'DIRECT PERMANENT ROUTE';

  const missionEvents = mission ? events.filter((event) => event.payload.mission_id === mission.mission_id) : [];
  const safeReached = missionEvents.some((event) => event.type === 'HERO_MISSION_COMPLETE') || String(mission?.status ?? '').toUpperCase() === 'COMPLETE';
  const enRoute = safeReached || mission?.status === 'IN_PROGRESS' || missionEvents.some((event) => event.type === 'CONVOY_PROGRESS' && event.payload?.status === 'IN_PROGRESS');
  const statusStep = safeReached ? 4 : enRoute ? 3 : mission ? 2 : guestId ? 1 : 0;
  const missionProgress = Math.round(Math.max(0, Math.min(100, Number(mission?.progress_pct ?? (safeReached ? 100 : 0)))));
  const recentMissionEvents = [...missionEvents].reverse().slice(0, 12);

  return <View style={styles.root}>
    <StatusBar style="light" />
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.topline}><View><Text style={styles.brand}>SANCTUARY OS</Text><Text style={styles.subbrand}>SANCTUARY COMMAND CIVILIAN NETWORK</Text></View><Text style={[styles.connection, { color: connected ? theme.safeColor : theme.warningColor }]}>{connected ? '● LIVE LINK' : '○ RECONNECTING'}</Text></View>
      <View style={styles.serverSettings}><TextInput value={serverDraft} onChangeText={setServerDraft} autoCapitalize="none" style={styles.serverInput} placeholder="http://YOUR_PC_IP:8000" placeholderTextColor={theme.textMuted} /><Pressable style={styles.serverButton} onPress={() => { try { setServerAddress(serverDraft); setNetworkRevision((value) => value + 1); setMessage('SERVER ADDRESS UPDATED · RECONNECTING'); } catch (error) { setMessage(error instanceof Error ? error.message : 'INVALID SERVER ADDRESS'); } }}><Text style={styles.serverButtonText}>APPLY SERVER IP</Text></Pressable></View>

      {activeTab === 'sos' && <>
        <Text style={styles.kicker}>SANCTUARY EVACUATION / CIVILIAN ACCESS</Text>
        <Text style={styles.heroTitle}>YOUR REALITY.{ '\n' }<Text style={{ color: theme.accentPrimary }}>YOUR SANCTUARY.</Text></Text>
        <Text style={styles.body}>Transmit your coordinates. SANCTUARY COMMAND will dynamically verify safe zones, assign an available hero and calculate your evacuation route.</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>GUEST ACCESS</Text>
          {guestId ? <Text style={styles.sessionId}>SESSION // {guestId}</Text> : <Text style={styles.muted}>One tap creates a guest identity for this device session.</Text>}
          <Pressable style={styles.primaryButton} onPress={() => void guestLogin()}><Text style={styles.primaryButtonText}>{guestId ? 'NEW GUEST SESSION' : 'ENTER AS GUEST  →'}</Text></Pressable>
        </View>
        {guestId.length > 0 && <View style={styles.card}>
          <Text style={styles.cardTitle}>DISTRESS ALERT / SOS</Text>
          <Text style={styles.label}>UNIVERSE</Text>
          <View style={styles.pickerWrap}><Picker selectedValue={universeId} onValueChange={(value) => setUniverseId(String(value))} dropdownIconColor={theme.accentPrimary} style={styles.picker}>
            {universes.map((item) => <Picker.Item key={item.id} label={item.name} value={item.id} color={theme.textPrimary} />)}
          </Picker></View>
          <Text style={styles.label}>STAR SYSTEM</Text>
          <View style={styles.pickerWrap}><Picker selectedValue={systemId} onValueChange={(value) => {
            const next = locations?.star_systems.find((item) => item.id === value);
            setSystemId(String(value)); setPlanetId(next?.planets[0]?.id ?? '');
          }} dropdownIconColor={theme.accentPrimary} style={styles.picker}>
            {(locations?.star_systems ?? []).map((item) => <Picker.Item key={item.id} label={item.name} value={item.id} color={theme.textPrimary} />)}
          </Picker></View>
          <Text style={styles.label}>PLANET</Text>
          <View style={styles.pickerWrap}><Picker selectedValue={planetId} onValueChange={(value) => setPlanetId(String(value))} dropdownIconColor={theme.accentPrimary} style={styles.picker}>
            {(selectedSystem?.planets ?? []).map((item) => <Picker.Item key={item.id} label={`${item.name} · ${item.state}`} value={item.id} color={theme.textPrimary} />)}
          </Picker></View>
          <Text style={styles.label}>CIVILIAN COUNT</Text>
          <TextInput value={count} onChangeText={setCount} keyboardType="numeric" style={styles.input} placeholder="85" placeholderTextColor={theme.textMuted} />
          <Text style={styles.label}>SEVERITY</Text>
          <View style={styles.pickerWrap}><Picker selectedValue={severity} onValueChange={(value) => setSeverity(String(value))} dropdownIconColor={theme.accentPrimary} style={styles.picker}>
            {([['Moderate', 'MEDIUM'], ['Critical', 'HIGH'], ['Catastrophic', 'CRITICAL']] as const).map(([label, value]) => <Picker.Item key={value} label={label} value={value} color={theme.textPrimary} />)}
          </Picker></View>
          <Text style={styles.label}>CALLER VOICE PROFILE</Text>
          <View style={styles.pickerWrap}><Picker selectedValue={callerGender} onValueChange={(value) => setCallerGender(value as 'Male' | 'Female')} dropdownIconColor={theme.accentPrimary} style={styles.picker}>
            <Picker.Item label="Female caller" value="Female" color={theme.textPrimary} />
            <Picker.Item label="Male caller" value="Male" color={theme.textPrimary} />
          </Picker></View>
          <Text style={styles.label}>OPTIONAL FIELD NOTE</Text>
          <TextInput value={customNotes} onChangeText={setCustomNotes} style={[styles.input, styles.noteInput]} placeholder="Describe what is happening at the site" placeholderTextColor={theme.textMuted} multiline maxLength={240} />
          <Text style={styles.label}>HAZARD TYPE</Text>
          <View style={styles.pickerWrap}><Picker selectedValue={hazard} onValueChange={(value) => setHazard(String(value))} dropdownIconColor={theme.accentPrimary} style={styles.picker}>
            {hazards.map((item) => <Picker.Item key={item} label={item.replaceAll('_', ' ')} value={item} color={theme.textPrimary} />)}
          </Picker></View>
          <Pressable style={[styles.primaryButton, busy && styles.disabled]} disabled={busy || !planetId} onPress={() => void sendSos()}>
            {busy ? <ActivityIndicator color={theme.bgPrimary} /> : <Text style={styles.primaryButtonText}>SEND SOS  →</Text>}
          </Pressable>
        </View>}
      </>}

      {activeTab === 'route' && <View style={styles.card}>
        <Text style={styles.kicker}>EVACUATION / ROUTE PLAN</Text>
        <Text style={styles.heroTitle}>ROUTE <Text style={{ color: theme.accentPrimary }}>DIRECTIVE.</Text></Text>
        {!mission ? <Text style={styles.empty}>SUBMIT AN SOS TO RECEIVE YOUR VERIFIED EVACUATION ROUTE.</Text> : <>
          <View style={styles.clearance}><Text style={styles.clearanceText}>{safeReached ? 'SAFE · ROUTE CLEARED' : 'ROUTE VERIFIED · LIVE TRACKING'}</Text></View>
          <Text style={styles.label}>ORIGIN</Text><Text style={styles.routeHeading}>{mission.source_zone ?? planetId}</Text>
          <Text style={styles.routeArrow}>↓  BOARDING DOCK / RELAY TRANSFER  ↓</Text>
          <Text style={styles.label}>DESTINATION SAFE ZONE</Text><Text style={styles.routeHeading}>{mission.destination_zone ?? 'Assigned sanctuary'}</Text>
          <Text style={styles.label}>ROUTE PROGRESS</Text><View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${missionProgress}%` }]} /></View>
          <Text style={styles.muted}>{missionProgress}% COMPLETE · ETA {safeReached ? 'ARRIVED' : `${Math.max(1, Math.ceil((mission.eta_seconds ?? 180) / 60))} MIN`}</Text>
          <Text style={styles.label}>ROUTE SEGMENTS</Text>
          {mission.segments.map((segment, index) => <View key={`${segment.planet_id}-${index}`} style={styles.routeStep}><Text style={styles.routeLine}>STEP {index + 1} · {segment.phase ? phaseLabel(segment.phase) : 'DIRECT ROUTE'}</Text><Text style={styles.stepDestination}>{segment.planet_id}</Text><Text style={styles.muted}>{segment.civilian_count} evacuees · {segment.status} · {(segment.route ?? []).join(' → ')}</Text></View>)}
          {mission.unmet_needs.length > 0 && <Text style={[styles.routeLine, { color: theme.dangerColor }]}>WARNING · UNMET NEEDS: {mission.unmet_needs.map((need) => `${need.resource} ${need.shortfall}`).join(' · ')}</Text>}
          <Text style={styles.label}>SHELTER INSTRUCTIONS</Text><Text style={styles.muted}>Follow the assigned hero to the designated safe-zone landing sector. Keep access corridors clear and report any new hazard through the Alerts tab.</Text>
        </>}
      </View>}

      {activeTab === 'alerts' && <View style={styles.card}>
        <Text style={styles.kicker}>LIVE COMMAND UPDATES</Text><Text style={styles.cardTitle}>RESCUE STATUS</Text>
        <Text style={styles.sessionId}>{guestId || 'NO ACTIVE GUEST SESSION'}</Text>
        <View style={styles.statusStepper}>
          {['SENT', 'COMMAND ALERTED', 'HERO ASSIGNED', 'RESCUE EN ROUTE', 'SAFE'].map((label, index) => <View key={label} style={styles.statusStep}><View style={[styles.statusNode, index <= statusStep && styles.statusNodeActive]} /><Text style={[styles.statusLabel, index <= statusStep && styles.statusLabelActive]}>{label}</Text></View>)}
        </View>
        <View style={styles.statusSummary}><Text style={styles.label}>ASSIGNED HERO</Text><Text style={styles.routeHeading}>{mission?.hero_name ?? 'Awaiting dispatch'}</Text><Text style={styles.label}>SHUTTLE ARRIVAL</Text><Text style={styles.routeHeading}>{safeReached ? 'ARRIVED' : mission ? `${Math.max(1, Math.ceil((mission.eta_seconds ?? 180) / 60))} MIN` : 'NOT DISPATCHED'}</Text><Text style={styles.label}>SHELTER CAPACITY UTILIZATION</Text><Text style={styles.routeHeading}>{Math.round(Number(telemetry?.avg_shelter_utilization_pct ?? 0))}%</Text></View>
        <Text style={styles.label}>LATEST COMMAND EVENTS</Text>
        {recentMissionEvents.length ? recentMissionEvents.map((event) => <Text key={event.id} style={styles.routeLine}>{event.type.replaceAll('_', ' ')} · {event.created_at ? new Date(event.created_at).toLocaleTimeString() : 'LIVE'}</Text>) : <Text style={styles.muted}>No mission updates have arrived yet.</Text>}
        <View style={styles.messageBox}><Text style={styles.messageText}>{message}</Text></View>
      </View>}
      <Text style={styles.footer}>SANCTUARY COMMAND · {telemetry?.active_crisis_level ?? 'L1'} · SECURE GUEST CHANNEL</Text>
    </ScrollView>
    <View style={styles.bottomTabs}>
      {([['sos', 'SOS', '01'], ['route', 'ROUTE PLAN', '02'], ['alerts', 'ALERTS', '03']] as const).map(([tab, label, number]) => <Pressable key={tab} style={[styles.tabButton, activeTab === tab && styles.tabButtonActive]} onPress={() => setActiveTab(tab)}><Text style={[styles.tabNumber, activeTab === tab && styles.tabTextActive]}>{number}</Text><Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>{label}</Text></Pressable>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bgPrimary },
  serverSettings: { flexDirection: 'row', gap: 7, marginBottom: 12 }, serverInput: { flex: 1, minHeight: 38, borderWidth: 1, borderColor: '#1f4e3d', color: theme.textPrimary, backgroundColor: '#030f0c', paddingHorizontal: 9, fontSize: 10 }, serverButton: { justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: '#2f6f57', backgroundColor: '#0b2119' }, serverButtonText: { color: theme.accentPrimary, fontWeight: '800', fontSize: 8 },
  content: { padding: 20, paddingBottom: 48 },
  topline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#1f4e3d', paddingBottom: 15, marginBottom: 25 },
  brand: { color: theme.accentPrimary, fontSize: 22, fontWeight: '900', letterSpacing: 2 },
  subbrand: { color: theme.textMuted, fontSize: 9, letterSpacing: 1.4, marginTop: 4 },
  connection: { fontSize: 9, letterSpacing: 1 },
  kicker: { color: theme.accentPrimary, fontSize: 9, letterSpacing: 2, marginBottom: 8 },
  heroTitle: { color: theme.textPrimary, fontSize: 42, fontWeight: '900', lineHeight: 43, letterSpacing: 1 },
  body: { color: theme.textMuted, fontSize: 12, lineHeight: 19, marginTop: 12, marginBottom: 16 },
  card: { backgroundColor: '#051712', borderWidth: 1, borderColor: '#1f4e3d', padding: 16, marginTop: 12 },
  cardTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '800', letterSpacing: 1, marginBottom: 11 },
  muted: { color: theme.textMuted, fontSize: 10, lineHeight: 16 },
  sessionId: { color: theme.accentPrimary, fontSize: 14, fontWeight: '700', marginBottom: 9 },
  primaryButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accentPrimary, marginTop: 16, paddingHorizontal: 12 },
  primaryButtonText: { color: '#171307', fontSize: 11, fontWeight: '900', letterSpacing: 1.1 },
  label: { color: theme.textMuted, fontSize: 9, letterSpacing: 1.2, marginTop: 14, marginBottom: 6 },
  pickerWrap: { borderWidth: 1, borderColor: '#2f6f57', backgroundColor: '#030f0c' },
  picker: { color: theme.textPrimary, height: 47 },
  input: { borderWidth: 1, borderColor: '#2f6f57', color: theme.textPrimary, backgroundColor: '#030f0c', padding: 11, height: 44 }, noteInput: { minHeight: 76, textAlignVertical: 'top' },
  disabled: { opacity: .55 },
  messageBox: { borderLeftWidth: 2, borderLeftColor: theme.accentPrimary, backgroundColor: '#0a2119', padding: 11, marginTop: 12 },
  messageText: { color: theme.textPrimary, fontSize: 10, lineHeight: 16 },
  routeLine: { color: theme.safeColor, fontSize: 10, lineHeight: 18, marginBottom: 6 },
  footer: { color: theme.textMuted, fontSize: 8, textAlign: 'center', letterSpacing: 1.1, marginTop: 22 },
  bottomTabs: { flexDirection: 'row', paddingHorizontal: 8, paddingTop: 7, paddingBottom: 8, backgroundColor: '#030f0c', borderTopWidth: 1, borderTopColor: '#1f4e3d' },
  tabButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3, borderWidth: 1, borderColor: 'transparent' },
  tabButtonActive: { borderColor: '#2f6f57', backgroundColor: '#0a2119' },
  tabNumber: { color: '#648276', fontSize: 8, letterSpacing: 1 }, tabText: { color: theme.textMuted, fontSize: 9, fontWeight: '800', letterSpacing: .8 }, tabTextActive: { color: theme.accentPrimary },
  clearance: { padding: 10, borderWidth: 1, borderColor: theme.safeColor, marginVertical: 10, backgroundColor: '#0b2419' }, clearanceText: { color: theme.safeColor, fontSize: 10, fontWeight: '900' },
  routeHeading: { color: theme.textPrimary, fontSize: 17, fontWeight: '900', marginBottom: 5 }, routeArrow: { color: theme.accentPrimary, textAlign: 'center', marginVertical: 12, fontSize: 9, letterSpacing: 1 },
  progressTrack: { height: 7, backgroundColor: '#10271e', borderRadius: 6, overflow: 'hidden', marginVertical: 8 }, progressFill: { height: '100%', backgroundColor: theme.safeColor, borderRadius: 6 },
  routeStep: { borderLeftWidth: 2, borderLeftColor: theme.accentPrimary, paddingLeft: 10, marginVertical: 7 }, stepDestination: { color: theme.textPrimary, fontSize: 13, fontWeight: '800', marginBottom: 3 },
  statusStepper: { gap: 8, marginVertical: 14 }, statusStep: { flexDirection: 'row', alignItems: 'center', gap: 9 }, statusNode: { width: 11, height: 11, borderRadius: 6, borderWidth: 1, borderColor: '#517165', backgroundColor: '#030f0c' }, statusNodeActive: { backgroundColor: theme.safeColor, borderColor: theme.safeColor }, statusLabel: { color: theme.textMuted, fontSize: 9, letterSpacing: .8 }, statusLabelActive: { color: theme.safeColor, fontWeight: '800' }, statusSummary: { borderTopWidth: 1, borderTopColor: '#1f4e3d', paddingTop: 8, marginTop: 8 },
});
