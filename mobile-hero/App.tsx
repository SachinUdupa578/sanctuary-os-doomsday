import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { apiRequest, API_BASE_URL, setServerAddress } from './src/api';
import { theme } from './src/theme';
import { useCommandStream } from './src/useCommandStream';
import HeroAvatar, { MobileHero } from './src/HeroAvatar';
import IncomingCommsCall, { MobileBriefingRequest } from './src/IncomingCommsCall';

type Mission = {
  mission_id: string; hero_id: string; hero_name: string; source_zone: string; destination_zone: string; route_notes: string;
  origin_universe: string; origin_planet_id: string; hazard_type: string; civilian_count: number; routed_count: number;
  route_mode: string; phase_order: number[];
  segments: { planet_id: string; civilian_count: number; status: string; route: string[]; phase: number }[];
  unmet_needs: { resource: string; shortfall: number }[]; assignment_reasoning: string; accepted: boolean; status: string;
  acknowledged?: boolean; dispatched?: boolean; launched?: boolean; boarded?: boolean; progress_pct?: number; eta_seconds?: number;
};

export default function App() {
  const [heroes, setHeroes] = useState<MobileHero[]>([]);
  const [heroId, setHeroId] = useState('tariq_zayn');
  const [pin, setPin] = useState('1234');
  const [authenticated, setAuthenticated] = useState(false);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [transmissions, setTransmissions] = useState<MobileBriefingRequest[]>([]);
  const [message, setMessage] = useState('Select an original hero identity to establish the command link.');
  const [busyId, setBusyId] = useState('');
  const seen = useRef(new Set<number>());
  const lastResetId = useRef(0);
  const { connected, events, telemetry } = useCommandStream('hero');
  const [serverDraft, setServerDraft] = useState(API_BASE_URL);
  const [activeTab, setActiveTab] = useState<'orders' | 'tracking' | 'log'>('orders');
  const [networkRevision, setNetworkRevision] = useState(0);
  const hero = heroes.find((item) => item.id === heroId);

  useEffect(() => { let active = true; void apiRequest<MobileHero[]>('/api/heroes').then((items) => { if (active) setHeroes(items.filter((item) => item.role !== 'Command Director')); }).catch((error) => { if (active) setMessage(error.message); }); return () => { active = false; }; }, [networkRevision]);

  const refreshMissions = async () => {
    try { setMissions(await apiRequest<Mission[]>(`/api/heroes/${heroId}/missions`)); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'MISSION SYNC FAILED'); }
  };
  useEffect(() => {
    if (!authenticated) return;
    void refreshMissions();
    const timer = setInterval(() => void refreshMissions(), 2200);
    return () => clearInterval(timer);
  }, [authenticated, heroId, networkRevision]);

  useEffect(() => {
    const resetEvent = events.find((event) => event.type === 'MULTIVERSE_RESET');
    if (resetEvent && resetEvent.id !== lastResetId.current) {
      lastResetId.current = resetEvent.id;
      seen.current.clear(); setMissions([]); setTransmissions([]);
      setMessage('MULTIVERSE RESET · HERO COMMAND READY');
      return;
    }
    if (!authenticated) return;
    for (const event of events) {
      if (seen.current.has(event.id) || event.type !== 'COMMS_AUDIO') continue;
      const payload = event.payload;
      if (payload.target_channel !== 'hero' || payload.speaker_type !== 'director_order') continue;
      if (String(payload.hero_id ?? '') !== heroId) continue;
      seen.current.add(event.id);
      const request: MobileBriefingRequest = {
        hero_id: heroId, speaker_type: 'director_order', target_channel: 'hero', event_type: 'evacuation_order',
        mission_id: String(payload.mission_id ?? ''), source_zone: String(payload.source_zone ?? 'Affected sector'),
        destination_zone: String(payload.destination_zone ?? 'Verified sanctuary'), threat_type: String(payload.threat_type ?? ''),
        route_notes: String(payload.route_notes ?? ''), evacuee_count: Number(payload.evacuee_count ?? 0),
      };
      setTransmissions((current) => [...current, request]);
      setMessage(`COMMAND DIRECTIVE RECEIVED · ${request.mission_id} · AUDIO READY`);
    }
  }, [events, authenticated, heroId]);

  const authenticate = () => {
    if (pin !== '1234') { setMessage('ACCESS DENIED · DEMONSTRATION PIN IS 1234'); return; }
    setAuthenticated(true);
    setMessage(`IDENTITY VERIFIED · ${hero?.name ?? heroId} CHANNEL OPEN`);
  };

  const command = async (mission: Mission, action: 'acknowledge' | 'accept' | 'launch' | 'boarded' | 'complete') => {
    setBusyId(mission.mission_id);
    try {
      const endpoint = `/api/heroes/${heroId}/missions/${mission.mission_id}/${action}`;
      await apiRequest(endpoint, { method: 'POST' });
      const messages = {
        acknowledge: 'ORDER ACKNOWLEDGED · COMMAND CONFIRMED',
        accept: 'MISSION ACCEPTED · COMMAND ACKNOWLEDGED',
        launch: 'RESCUE LAUNCHED · COMMAND GRID UPDATED',
        boarded: 'EVACUEES BOARDED · CONVOY READY TO COMPLETE',
        complete: 'MISSION COMPLETE · PHASE 2 RELOCATION CHECK EXECUTED',
      };
      setMessage(messages[action]);
      await refreshMissions();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'MISSION COMMAND FAILED'); }
    finally { setBusyId(''); }
  };

  const setTrackingSpeed = async (mission: Mission, mode: '1x' | '3x' | '+25%') => {
    try {
      await apiRequest(`/api/heroes/${heroId}/missions/${mission.mission_id}/speed`, { method: 'POST', body: JSON.stringify({ mode }) });
      setMessage(mode === '+25%' ? 'TRACKING DEMO · ADVANCED 25%' : `TRACKING SPEED · ${mode}`);
      await refreshMissions();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'TRACKING CONTROL FAILED'); }
  };

  const sendStatusPing = async () => {
    try {
      await apiRequest(`/api/heroes/${heroId}/status-ping?note=${encodeURIComponent('Field channel nominal. Reviewing active evacuation routes.')}`, { method: 'POST' });
      setMessage('STATUS PING SENT TO COMMAND');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'STATUS PING FAILED'); }
  };

  const activeMission = missions.find((item) => item.launched && item.status === 'IN_PROGRESS');
  const missionProgress = Math.round(Math.max(0, Math.min(100, Number(activeMission?.progress_pct ?? 0))));

  return <View style={styles.root}>
    <StatusBar style="light" />
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.topline}><View><Text style={styles.brand}>SANCTUARY OS</Text><Text style={styles.subbrand}>FIELD OPERATIONS TERMINAL</Text></View><Text style={[styles.connection, { color: connected ? theme.safeColor : theme.warningColor }]}>{connected ? '● LIVE LINK' : '○ RECONNECTING'}</Text></View>
      <View style={styles.serverSettings}><TextInput value={serverDraft} onChangeText={setServerDraft} autoCapitalize="none" style={styles.serverInput} placeholder="http://YOUR_PC_IP:8000" placeholderTextColor={theme.textMuted} /><Pressable style={styles.serverButton} onPress={() => { try { setServerAddress(serverDraft); setNetworkRevision((value) => value + 1); setMessage('SERVER ADDRESS UPDATED · RECONNECTING'); } catch (error) { setMessage(error instanceof Error ? error.message : 'INVALID SERVER ADDRESS'); } }}><Text style={styles.serverButtonText}>APPLY SERVER IP</Text></Pressable></View>
      {!authenticated ? <>
        <Text style={styles.kicker}>RESPONSE / FIELD CHANNEL</Text>
        <Text style={styles.heroTitle}>HERO <Text style={{ color: theme.accentPrimary }}>COMMAND.</Text>{'\n'}MISSION READY.</Text>
        <Text style={styles.body}>Select one of the six field specialists, authenticate, and receive encrypted orders from Command.</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>FIELD HERO AUTHENTICATION</Text>
          <View style={styles.heroGrid}>
            {heroes.map((item) => <Pressable key={item.id} onPress={() => setHeroId(item.id)} style={[styles.heroChoice, heroId === item.id && styles.heroChoiceSelected]}>
              <HeroAvatar hero={item} style={styles.choicePortrait} />
              <Text style={styles.heroName}>{item.name}</Text><Text style={styles.muted}>{item.role}</Text>
            </Pressable>)}
          </View>
          <Text style={styles.label}>DEMONSTRATION PIN</Text>
          <TextInput value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry style={styles.input} />
          <Pressable style={styles.primaryButton} onPress={authenticate}><Text style={styles.primaryButtonText}>AUTHENTICATE HERO →</Text></Pressable>
        </View>
      </> : <>
        <View style={styles.card}>
          <View style={styles.identity}><HeroAvatar hero={hero!} style={styles.identityAvatar} /><View style={{ flex: 1 }}>
            <Text style={styles.kicker}>AUTHENTICATED FIELD HERO</Text><Text style={styles.cardTitle}>{hero?.name}</Text><Text style={styles.muted}>{hero?.role}{hero?.callsign && !hero.name.toLowerCase().includes('callsign:') ? ` · ${hero.callsign}` : ''}</Text><Text style={styles.muted}>{hero?.voice_vibe}</Text>
          </View></View>
          <Pressable style={styles.secondaryButton} onPress={() => { setAuthenticated(false); setMissions([]); setTransmissions([]); }}><Text style={styles.secondaryButtonText}>SWITCH FIELD HERO</Text></Pressable>
        </View>

        {activeTab === 'orders' && <View style={styles.card}>
          <View style={styles.queueHeading}><Text style={styles.cardTitle}>DIRECTOR'S ORDERS</Text><Text style={styles.kicker}>{missions.length} ASSIGNED</Text></View>
          {missions.length === 0 ? <Text style={styles.empty}>NO ACTIVE CRISIS ASSIGNED {'\n'}STANDBY FOR COMMAND DIRECTIVE</Text> : missions.map((mission) => <View key={mission.mission_id} style={styles.mission}>
            <Text style={styles.kicker}>MISSION {mission.mission_id}</Text><Text style={styles.missionTitle}>{mission.origin_universe} · {mission.hazard_type.replaceAll('_', ' ')}</Text>
            <Text style={styles.muted}>FROM {mission.source_zone || mission.origin_planet_id}</Text><Text style={styles.muted}>TO {mission.destination_zone}</Text>
            <Text style={styles.muted}>{mission.civilian_count} CIVILIANS · {mission.route_mode.replaceAll('_', ' ')} · {mission.status}</Text>
            <Text style={styles.reasoning}>{mission.assignment_reasoning}</Text>
            {mission.segments.map((segment, index) => <Text key={`${segment.planet_id}-${index}`} style={styles.routeLine}>PHASE {segment.phase} · {segment.civilian_count} → {segment.planet_id} · {segment.status}</Text>)}
            {mission.unmet_needs.length > 0 && <Text style={[styles.routeLine, { color: theme.dangerColor }]}>UNMET NEEDS · {mission.unmet_needs.map((item) => `${item.resource}:${item.shortfall}`).join(' / ')}</Text>}
            {!mission.acknowledged && <Pressable disabled={busyId === mission.mission_id} style={styles.secondaryButton} onPress={() => void command(mission, 'acknowledge')}><Text style={styles.secondaryButtonText}>ACKNOWLEDGE ORDER</Text></Pressable>}
            {mission.acknowledged && !mission.accepted && <Pressable disabled={busyId === mission.mission_id} style={styles.primaryButton} onPress={() => void command(mission, 'accept')}>{busyId === mission.mission_id ? <ActivityIndicator color={theme.bgPrimary} /> : <Text style={styles.primaryButtonText}>ACCEPT MISSION</Text>}</Pressable>}
            {mission.accepted && !mission.launched && <Pressable disabled={busyId === mission.mission_id} style={styles.primaryButton} onPress={() => void command(mission, 'launch')}>{busyId === mission.mission_id ? <ActivityIndicator color={theme.bgPrimary} /> : <Text style={styles.primaryButtonText}>START EVACUATION / EN ROUTE</Text>}</Pressable>}
            {mission.launched && !mission.boarded && <Pressable disabled={busyId === mission.mission_id} style={styles.secondaryButton} onPress={() => void command(mission, 'boarded')}><Text style={styles.secondaryButtonText}>MARK EVACUEES BOARDED</Text></Pressable>}
            {mission.launched && mission.status !== 'COMPLETE' && <Pressable disabled={busyId === mission.mission_id} style={[styles.dangerButton, busyId === mission.mission_id && styles.disabled]} onPress={() => void command(mission, 'complete')}>{busyId === mission.mission_id ? <ActivityIndicator color={theme.bgPrimary} /> : <Text style={styles.dangerButtonText}>COMPLETE EVACUATION</Text>}</Pressable>}
          </View>)}
        </View>}

        {activeTab === 'tracking' && <View style={styles.card}>
          <Text style={styles.kicker}>LIVE CONVOY TELEMETRY</Text><Text style={styles.cardTitle}>EVACUATION TRACKING</Text>
          {!activeMission ? <Text style={styles.empty}>NO ACTIVE CONVOY · ACCEPT A DIRECTIVE TO BEGIN TRACKING.</Text> : <>
            <Text style={styles.missionTitle}>{activeMission.source_zone || activeMission.origin_planet_id}</Text><Text style={styles.routeDestination}>↓  ROUTING TO  ↓</Text><Text style={styles.missionTitle}>{activeMission.destination_zone}</Text>
            <View style={styles.trackingRoute}><View style={[styles.trackingProgress, { width: `${missionProgress}%` }]} /><View style={[styles.trackingBeacon, { left: `${Math.max(1, Math.min(98, missionProgress))}%` }]} /></View>
            <View style={styles.trackingMetrics}><View><Text style={styles.label}>PROGRESS</Text><Text style={styles.metricValue}>{missionProgress}%</Text></View><View><Text style={styles.label}>ETA</Text><Text style={styles.metricValue}>{Math.max(0, Math.ceil((activeMission.eta_seconds ?? 0) / 60))} MIN</Text></View><View><Text style={styles.label}>CORRIDOR</Text><Text style={styles.metricValue}>NOMINAL</Text></View></View>
            <Text style={styles.label}>DEMO SIMULATION SPEED</Text>
            <View style={styles.speedControls}>
              {(['1x', '3x', '+25%'] as const).map((mode) => <Pressable key={mode} style={styles.speedButton} onPress={() => void setTrackingSpeed(activeMission, mode)}><Text style={styles.speedButtonText}>{mode}</Text></Pressable>)}
            </View>
            <Text style={styles.muted}>Tracking is synchronized with the Director's multiverse viewer through the command stream.</Text>
          </>}
        </View>}

        {activeTab === 'log' && <View style={styles.card}>
          <Text style={styles.kicker}>FIELD HISTORY / STATUS CHANNEL</Text><Text style={styles.cardTitle}>MISSION LOG</Text>
          <Pressable style={styles.secondaryButton} onPress={() => void sendStatusPing()}><Text style={styles.secondaryButtonText}>SEND STATUS PING TO COMMAND</Text></Pressable>
          {missions.length ? [...missions].reverse().map((mission) => <View key={mission.mission_id} style={styles.mission}>
            <Text style={styles.kicker}>{mission.status} · {mission.mission_id}</Text><Text style={styles.missionTitle}>{mission.source_zone || mission.origin_planet_id} → {mission.destination_zone}</Text><Text style={styles.muted}>{mission.hazard_type.replaceAll('_', ' ')} · {mission.civilian_count} CIVILIANS · {Math.round(mission.progress_pct ?? 0)}%</Text>
          </View>) : <Text style={styles.empty}>NO FIELD MISSIONS RECORDED.</Text>}
        </View>}
      </>}
      <View style={styles.messageBox}><Text style={styles.messageText}>{message}</Text></View>
      <Text style={styles.footer}>COMMAND DIRECTIVE · {telemetry?.active_crisis_level ?? 'L1'} · SECURE FIELD LINK</Text>
    </ScrollView>
    {authenticated && <View style={styles.bottomTabs}>
      {([['orders', 'ORDERS', '01'], ['tracking', 'TRACKING', '02'], ['log', 'MISSION LOG', '03']] as const).map(([tab, label, number]) => <Pressable key={tab} style={[styles.tabButton, activeTab === tab && styles.tabButtonActive]} onPress={() => setActiveTab(tab)}><Text style={[styles.tabNumber, activeTab === tab && styles.tabTextActive]}>{number}</Text><Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>{label}</Text></Pressable>)}
    </View>}
    {transmissions.length > 0 && hero && <IncomingCommsCall request={transmissions[0]} hero={hero} onClose={() => setTransmissions((current) => current.slice(1))} />}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bgPrimary }, content: { padding: 20, paddingBottom: 48 },
  serverSettings: { flexDirection: 'row', gap: 7, marginBottom: 12 }, serverInput: { flex: 1, minHeight: 38, borderWidth: 1, borderColor: '#1f4e3d', color: theme.textPrimary, backgroundColor: '#030f0c', paddingHorizontal: 9, fontSize: 10 }, serverButton: { justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: '#2f6f57', backgroundColor: '#0b2119' }, serverButtonText: { color: theme.accentPrimary, fontWeight: '800', fontSize: 8 },
  topline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#1f4e3d', paddingBottom: 15, marginBottom: 25 },
  brand: { color: theme.accentPrimary, fontSize: 22, fontWeight: '900', letterSpacing: 2 }, subbrand: { color: theme.textMuted, fontSize: 9, letterSpacing: 1.4, marginTop: 4 },
  connection: { fontSize: 9, letterSpacing: 1 }, kicker: { color: theme.accentPrimary, fontSize: 9, letterSpacing: 1.6, marginBottom: 7 },
  heroTitle: { color: theme.textPrimary, fontSize: 42, fontWeight: '900', lineHeight: 43, letterSpacing: 1 },
  body: { color: theme.textMuted, fontSize: 12, lineHeight: 19, marginTop: 12, marginBottom: 16 },
  card: { backgroundColor: '#051712', borderWidth: 1, borderColor: '#1f4e3d', padding: 15, marginTop: 12 },
  cardTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '900', letterSpacing: .9, marginBottom: 11 },
  heroGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, heroChoice: { width: '31%', borderWidth: 1, borderColor: '#1f4e3d', backgroundColor: '#030f0c', padding: 7 },
  heroChoiceSelected: { borderColor: '#d9a738', backgroundColor: '#10271e' }, choicePortrait: { width: 74, height: 74, alignSelf: 'center' }, heroName: { color: theme.textPrimary, fontSize: 10, fontWeight: '900', marginTop: 6 },
  muted: { color: theme.textMuted, fontSize: 9, lineHeight: 15 }, label: { color: theme.textMuted, fontSize: 9, letterSpacing: 1.2, marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#2f6f57', color: theme.textPrimary, backgroundColor: '#030f0c', padding: 11, height: 44 },
  primaryButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accentPrimary, marginTop: 13, paddingHorizontal: 10 },
  primaryButtonText: { color: '#171307', fontSize: 10, fontWeight: '900', letterSpacing: .9 },
  secondaryButton: { borderWidth: 1, borderColor: '#2f6f57', alignItems: 'center', padding: 10, marginTop: 12 }, secondaryButtonText: { color: theme.textMuted, fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  identity: { flexDirection: 'row', gap: 12, alignItems: 'center' }, identityAvatar: { width: 78, height: 78 },
  queueHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mission: { borderWidth: 1, borderColor: '#1f4e3d', backgroundColor: '#030f0c', padding: 12, marginTop: 10 },
  missionTitle: { color: theme.textPrimary, fontSize: 17, fontWeight: '900', marginBottom: 4 }, reasoning: { color: '#b5c9bd', fontSize: 10, lineHeight: 16, marginVertical: 9 },
  routeLine: { color: theme.safeColor, fontSize: 9, lineHeight: 16, marginBottom: 5 },
  dangerButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(218,64,80,.12)', borderWidth: 1, borderColor: theme.dangerColor, marginTop: 10 },
  dangerButtonText: { color: '#ff9ba2', fontSize: 10, fontWeight: '900', letterSpacing: .8 }, disabled: { opacity: .5 },
  empty: { color: theme.textMuted, textAlign: 'center', fontSize: 9, lineHeight: 18, paddingVertical: 22, letterSpacing: .8 },
  messageBox: { borderLeftWidth: 2, borderLeftColor: theme.accentPrimary, backgroundColor: '#0a2119', padding: 11, marginTop: 12 },
  messageText: { color: theme.textPrimary, fontSize: 10, lineHeight: 16 }, footer: { color: theme.textMuted, fontSize: 8, textAlign: 'center', letterSpacing: 1.1, marginTop: 22 },
  bottomTabs: { flexDirection: 'row', paddingHorizontal: 8, paddingTop: 7, paddingBottom: 8, backgroundColor: '#030f0c', borderTopWidth: 1, borderTopColor: '#1f4e3d' },
  tabButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3, borderWidth: 1, borderColor: 'transparent' }, tabButtonActive: { borderColor: '#2f6f57', backgroundColor: '#0a2119' }, tabNumber: { color: '#648276', fontSize: 8, letterSpacing: 1 }, tabText: { color: theme.textMuted, fontSize: 9, fontWeight: '800', letterSpacing: .8 }, tabTextActive: { color: theme.accentPrimary },
  routeDestination: { textAlign: 'center', color: theme.accentPrimary, fontSize: 9, marginVertical: 8 }, trackingRoute: { height: 10, borderRadius: 6, backgroundColor: '#10271e', marginTop: 26, marginBottom: 14, position: 'relative', justifyContent: 'center' }, trackingProgress: { height: '100%', backgroundColor: theme.safeColor, borderRadius: 6 }, trackingBeacon: { position: 'absolute', width: 18, height: 18, borderRadius: 9, marginLeft: -9, backgroundColor: theme.accentPrimary, borderWidth: 2, borderColor: '#fff2c9' }, trackingMetrics: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 12 }, metricValue: { color: theme.textPrimary, fontSize: 15, fontWeight: '900' }, speedControls: { flexDirection: 'row', gap: 8, marginVertical: 9 }, speedButton: { flex: 1, minHeight: 42, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#2f6f57', backgroundColor: '#0a2119' }, speedButtonText: { color: theme.accentPrimary, fontWeight: '900', fontSize: 11 },
});
