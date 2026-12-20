import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Audio } from 'expo-av';
import * as Speech from 'expo-speech';
import { API_BASE_URL, apiRequest } from './api';
import HeroAvatar, { MobileHero } from './HeroAvatar';

export interface MobileBriefingRequest {
  hero_id: string; speaker_type?: 'director_order'; target_channel?: 'hero'; event_type: 'evacuation_order' | 'status_update' | 'mission_complete';
  source_zone?: string; destination_zone?: string; threat_type?: string; route_notes?: string;
  evacuee_count?: number; mission_id?: string;
}
interface Props { request: MobileBriefingRequest; hero: MobileHero; onClose: () => void }

function localScript(request: MobileBriefingRequest, hero: MobileHero) {
  const from = (request.source_zone || 'the affected sector').replace(/[_/\\-]+/g, ' ');
  const to = (request.destination_zone || 'the nearest verified safe zone').replace(/[_/\\-]+/g, ' ');
  const hazard = (request.threat_type || 'active threat').replace(/_/g, ' ').toLowerCase();
  const count = `${(request.evacuee_count ?? 0).toLocaleString()} civilians`;
  if (request.speaker_type === 'director_order') return `Field unit, this is your Command Director. Urgent ${hazard} incident in ${from}. Move ${count} out of ${from} and route them to ${to}. Acknowledge the directive and move now.`;
  const spokenHero = hero.name.replace(/\s*\(Callsign:\s*([^)]+)\)/i, ', callsign $1');
  if (request.event_type === 'mission_complete') return `Director Hale, ${spokenHero} reporting in. The ${hazard} incident affecting ${from} has been contained. ${count} reached ${to} safely. The sector is secure. Over.`;
  if (request.event_type === 'status_update') return `Director Hale, ${spokenHero} with a field update. ${count} are moving from ${from} to ${to}. ${request.route_notes || 'The route remains verified'}. Standing by. Over.`;
  return `Director Hale, ${spokenHero} reporting. ${hazard} activity is confirmed in ${from}. Move ${count} out of ${from} and route them to ${to}. ${request.route_notes || 'Use the verified evacuation corridor'}. Moving now. Over.`;
}

export default function IncomingCommsCall({ request, hero, onClose }: Props) {
  const [script, setScript] = useState('Establishing secure audio channel…');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [state, setState] = useState('CONNECTING');
  const [muted, setMuted] = useState(false);
  const [needsPlay, setNeedsPlay] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const sound = useRef<Audio.Sound | null>(null);
  const fade = useRef(new Animated.Value(1)).current;
  const wavePulse = useRef(new Animated.Value(0)).current;
  const closed = useRef(false);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = () => {
    if (closed.current) return;
    closed.current = true;
    if (finishTimer.current) clearTimeout(finishTimer.current);
    finishTimer.current = null;
    Animated.timing(fade, { toValue: 0, duration: 450, useNativeDriver: true }).start(({ finished }) => { if (finished) onClose(); });
  };

  const scheduleFinish = () => {
    if (finishTimer.current) clearTimeout(finishTimer.current);
    finishTimer.current = setTimeout(finish, 1200);
  };

  const play = async (url = audioUrl, speechLine = script) => {
    if (finishTimer.current) clearTimeout(finishTimer.current);
    finishTimer.current = null;
    closed.current = false;
    setNeedsPlay(false);
    setSpeaking(true);
    try {
      Speech.stop();
      await Audio.setAudioModeAsync({ playsInSilentModeIOS: true, staysActiveInBackground: false, shouldDuckAndroid: true });
      if (sound.current) { await sound.current.unloadAsync(); sound.current = null; }
      if (url) {
        const created = await Audio.Sound.createAsync({ uri: `${API_BASE_URL}${url}` }, { shouldPlay: true, volume: muted ? 0 : 1 });
        sound.current = created.sound;
        created.sound.setOnPlaybackStatusUpdate((status) => {
          if (status.isLoaded && status.didJustFinish) { setSpeaking(false); setState('TRANSMISSION COMPLETE'); scheduleFinish(); }
        });
      } else {
        const voice = hero.browser_voice;
        const requestedGender = request.speaker_type === 'director_order' ? 'Male' : (hero.gender ?? 'Male');
        const systemVoices = await Speech.getAvailableVoicesAsync().catch(() => []);
        const genderHints = requestedGender === 'Male'
          ? ['david', 'mark', 'george', 'daniel', 'guy', 'alex', 'christopher', 'andrew', 'brian', 'eric', 'thomas', 'william', 'roger', 'james']
          : ['zira', 'hazel', 'samantha', 'aria', 'jenny', 'susan', 'emma', 'michelle', 'sonia', 'ana', 'ava'];
        const genderVoice = systemVoices.find((candidate) => {
          const identity = `${candidate.name} ${candidate.identifier}`.toLowerCase();
          return candidate.language.toLowerCase().startsWith('en') && genderHints.some((hint) => identity.includes(hint));
        });
        if (request.speaker_type === 'director_order' && !genderVoice) {
          setSpeaking(false);
          setNeedsPlay(true);
          setState('MALE LOCAL VOICE UNAVAILABLE · NEURAL VOICE REQUIRED');
          return;
        }
        Speech.speak(speechLine, { ...(genderVoice ? { voice: genderVoice.identifier } : {}), rate: request.speaker_type === 'director_order' ? 0.96 : voice?.rate ?? 1, pitch: request.speaker_type === 'director_order' ? 0.82 : voice?.pitch ?? 1, onStart: () => { setSpeaking(true); setState('LOCAL VOICE ACTIVE'); }, onDone: () => { setSpeaking(false); setState('TRANSMISSION COMPLETE'); scheduleFinish(); }, onStopped: () => setSpeaking(false), onError: () => { setSpeaking(false); setNeedsPlay(true); setState('PLAYBACK NEEDS USER ACTION'); } });
      }
    } catch {
      setSpeaking(false);
      setNeedsPlay(true);
      setState('TAP TO ACCEPT TRANSMISSION');
    }
  };

  useEffect(() => {
    let active = true;
    void apiRequest<{ script: string; audio_url: string | null; audio_error?: string }>('/api/briefing/speak', {
      method: 'POST', body: JSON.stringify(request),
    }).then((result) => {
      if (!active) return;
      setScript(result.script);
      setAudioUrl(result.audio_url);
      setState(result.audio_url ? 'NEURAL VOICE READY' : 'LOCAL VOICE FALLBACK');
      void play(result.audio_url, result.script);
    }).catch(() => {
      if (!active) return;
      setScript(localScript(request, hero));
      setState('LOCAL VOICE FALLBACK');
      void play(null, localScript(request, hero));
    });
    return () => {
      active = false;
      Speech.stop();
      if (sound.current) { void sound.current.unloadAsync(); sound.current = null; }
    };
  }, [request.mission_id, request.event_type, hero.id]);

  useEffect(() => {
    if (!speaking) {
      wavePulse.stopAnimation();
      wavePulse.setValue(0);
      return;
    }
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(wavePulse, { toValue: 1, duration: 260, useNativeDriver: false }),
      Animated.timing(wavePulse, { toValue: 0, duration: 300, useNativeDriver: false }),
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [speaking, wavePulse]);

  useEffect(() => {
    if (sound.current) void sound.current.setVolumeAsync(muted ? 0 : 1);
    if (muted) Speech.pause(); else Speech.resume();
  }, [muted]);

  useEffect(() => () => {
    if (finishTimer.current) clearTimeout(finishTimer.current);
  }, []);

  const replay = () => { closed.current = false; void play(audioUrl, script); };
  return <Modal visible transparent animationType="fade" onRequestClose={finish}>
    <Animated.View style={[styles.overlay, { opacity: fade }]}>
      <View style={styles.card}>
        <View style={styles.header}><View style={styles.dot} /><View style={{ flex: 1 }}><Text style={styles.kicker}>INCOMING TRANSMISSION · {request.event_type.replaceAll('_', ' ').toUpperCase()}</Text><Text style={styles.status}>{state}</Text></View><Pressable onPress={finish}><Text style={styles.close}>×</Text></Pressable></View>
        <View style={styles.identity}>{request.speaker_type === 'director_order' ? <View style={styles.commandBadge}><Text style={styles.commandBadgeText}>COMMAND</Text><Text style={styles.commandBadgeText}>DIRECTIVE</Text></View> : <View style={[styles.avatarHalo, speaking && styles.avatarSpeaking]}><HeroAvatar hero={hero} style={styles.avatar} /></View>}<View style={{ flex: 1 }}><Text style={styles.heroName}>{request.speaker_type === 'director_order' ? 'COMMAND DIRECTIVE • DIRECTOR' : hero.name}</Text><Text style={styles.role}>{request.speaker_type === 'director_order' ? 'COMMAND AUTHORITY · SECURE FIELD ORDER' : hero.role}</Text><View style={styles.wave}>{Array.from({ length: 38 }, (_, index) => <Animated.View key={index} style={[styles.wavebar, { height: wavePulse.interpolate({ inputRange: [0, 1], outputRange: [3 + (index % 3), 11 + ((index * 7) % 17)] }) }]} />)}</View></View></View>
        <Text style={styles.transcriptLabel}>RADIO TRANSCRIPT</Text><Text style={styles.script}>{script}</Text>
        <View style={styles.controls}>
          {needsPlay && <Pressable style={styles.accept} onPress={replay}><Text style={styles.acceptText}>ACCEPT TRANSMISSION / PLAY</Text></Pressable>}
          {!needsPlay && <Pressable style={styles.control} onPress={replay}><Text style={styles.controlText}>PLAY / REPLAY</Text></Pressable>}
          <Pressable style={styles.control} onPress={() => setMuted((value) => !value)}><Text style={styles.controlText}>{muted ? 'UNMUTE' : 'MUTE'}</Text></Pressable>
          <Pressable style={styles.control} onPress={finish}><Text style={styles.controlText}>DISMISS</Text></Pressable>
        </View>
      </View>
    </Animated.View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', padding: 12, backgroundColor: 'rgba(0,8,4,.42)' },
  card: { backgroundColor: '#051712', borderWidth: 1, borderColor: '#2f6f57', borderLeftWidth: 3, borderLeftColor: '#d9a738', padding: 13, shadowColor: '#d9a738', shadowOpacity: .3, shadowRadius: 18, elevation: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: '#1f4e3d', paddingBottom: 8 },
  dot: { width: 7, height: 7, borderRadius: 5, backgroundColor: '#f0cc5c' }, kicker: { color: '#f0cc5c', fontSize: 8, letterSpacing: 1 }, status: { color: '#91aa9e', fontSize: 8, marginTop: 3 }, close: { color: '#e6f4ee', fontSize: 26 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 12 }, avatarHalo: { borderRadius: 48, borderWidth: 2, borderColor: '#d9a738', padding: 3, shadowColor: '#d9a738', shadowOpacity: .55, shadowRadius: 14 }, avatarSpeaking: { borderColor: '#f0cc5c' }, avatar: { width: 82, height: 82 },
  commandBadge: { width: 82, height: 82, borderRadius: 41, borderWidth: 1.5, borderColor: '#d9a738', backgroundColor: '#10271e', alignItems: 'center', justifyContent: 'center' }, commandBadgeText: { color: '#f0cc5c', fontSize: 9, fontWeight: '900', letterSpacing: .7 }, heroName: { color: '#e6f4ee', fontWeight: '900', fontSize: 18 }, role: { color: '#91aa9e', fontSize: 8, marginTop: 3 }, wave: { height: 37, flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 7 }, wavebar: { flex: 1, maxWidth: 4, backgroundColor: '#d9a738', borderRadius: 2, opacity: .9 },
  transcriptLabel: { color: '#d9a738', fontSize: 8, letterSpacing: 1, marginTop: 2 }, script: { color: '#d7edf7', fontSize: 11, lineHeight: 18, marginTop: 5, maxHeight: 110 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12 }, control: { borderWidth: 1, borderColor: '#2f6f57', backgroundColor: '#0b2119', paddingHorizontal: 10, paddingVertical: 8 }, controlText: { color: '#e6f4ee', fontSize: 8, fontWeight: '800' }, accept: { backgroundColor: '#f0cc5c', paddingHorizontal: 10, paddingVertical: 8 }, acceptText: { color: '#171307', fontSize: 8, fontWeight: '900' },
});
