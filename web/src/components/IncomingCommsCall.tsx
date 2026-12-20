import { useCallback, useEffect, useRef, useState } from 'react';
import { api, API_BASE_URL } from '../lib/api';
import type { BriefingResponse, CommsCallItem, Hero } from '../types';
import HeroAvatar from './HeroAvatar';

interface Props {
  item?: CommsCallItem;
  hero?: Hero;
  audioArmed: boolean;
  onAudioArmed: () => void;
  onDismiss: () => void;
}

const MALE_VOICE_HINTS = ['david', 'mark', 'george', 'daniel', 'guy', 'alex', 'ryan', 'christopher', 'andrew', 'brian', 'eric', 'thomas', 'william', 'roger', 'james'];
const FEMALE_VOICE_HINTS = ['zira', 'hazel', 'samantha', 'aria', 'jenny', 'susan', 'emma', 'michelle', 'sonia', 'ana', 'ava'];

function fallbackLine(item: CommsCallItem, hero?: Hero): string {
  const spoken = hero?.name ?? 'Field operator';
  const clean = (value: string | undefined, fallback: string) =>
    (value || fallback).replace(/[_/\\-]+/g, ' ').replace(/\bNexus Prime SYS (\d+)\b/gi, 'Nexus Prime sector $1').replace(/\s+/g, ' ').trim();
  const from = clean(item.source_zone, 'the affected sector');
  const to = clean(item.destination_zone || item.safe_zone, 'the nearest sanctuary');
  const threat = clean(item.threat_type || item.incident, 'the active threat').toLowerCase();
  const count = Number(item.evacuee_count ?? item.civilian_count ?? 1);
  if (item.speaker_type === 'civilian_sos') {
    return `Command, please come in! We've got ${threat} tearing through ${from}. There are ${count} people here and the shelter route is cut off. Please send a rescue team fast!`;
  }
  if (item.event_type === 'mission_complete') return `Director, ${spoken} reporting in. The threat at ${from} has been contained. ${count} evacuees reached ${to} safely. Sector stable. Over.`;
  if (item.event_type === 'status_update') return `Director, ${spoken} with a field update. Our team is moving from ${from} toward ${to}. The corridor is holding. Over.`;
  return `Director, ${spoken} reporting. ${threat} activity is confirmed in ${from}. Move ${count} civilians out of ${from} and route them to ${to}. Moving now. Over.`;
}

function selectBrowserVoice(gender: 'Male' | 'Female', locale: string): SpeechSynthesisVoice | undefined {
  if (!('speechSynthesis' in window)) return undefined;
  const voices = window.speechSynthesis.getVoices();
  const hints = gender === 'Male' ? MALE_VOICE_HINTS : FEMALE_VOICE_HINTS;
  const candidates = voices.filter((voice) => {
    const name = voice.name.toLowerCase();
    return hints.some((hint) => name.includes(hint));
  });
  const localeMatch = candidates.find((voice) => voice.lang.toLowerCase().startsWith(locale.toLowerCase()));
  return localeMatch ?? candidates[0];
}

async function waitForBrowserVoice(gender: 'Male' | 'Female', locale: string): Promise<SpeechSynthesisVoice | undefined> {
  const immediate = selectBrowserVoice(gender, locale);
  if (immediate) return immediate;
  if (!('speechSynthesis' in window)) return undefined;
  await new Promise<void>((resolve) => {
    let finished = false;
    const complete = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      window.speechSynthesis.removeEventListener('voiceschanged', complete);
      resolve();
    };
    const timeout = window.setTimeout(complete, 1200);
    window.speechSynthesis.addEventListener('voiceschanged', complete, { once: true });
  });
  return selectBrowserVoice(gender, locale);
}

export default function IncomingCommsCall({ item, hero, audioArmed, onAudioArmed, onDismiss }: Props) {
  const [response, setResponse] = useState<BriefingResponse | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('COMMS STANDBY');
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [filterEnabled, setFilterEnabled] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const filterRef = useRef<BiquadFilterNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bufferRef = useRef<AudioBuffer | null>(null);
  const speechRef = useRef<SpeechSynthesisUtterance | null>(null);
  const animationRef = useRef(0);
  const finishTimerRef = useRef<number | null>(null);
  const speakFallbackRef = useRef(false);
  const itemId = item?.id;

  const audioGraph = useCallback(async () => {
    const AudioContextClass = window.AudioContext;
    if (!AudioContextClass) throw new Error('WEB_AUDIO_UNAVAILABLE');
    if (!audioContextRef.current) audioContextRef.current = new AudioContextClass();
    const context = audioContextRef.current;
    if (!analyserRef.current) {
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.86;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1750;
      filter.Q.value = 0.58;
      const gain = context.createGain();
      gain.gain.value = muted ? 0 : 0.92;
      filter.connect(analyser);
      analyser.connect(gain);
      gain.connect(context.destination);
      analyserRef.current = analyser;
      filterRef.current = filter;
      gainRef.current = gain;
    }
    await context.resume();
    return context;
  }, [muted]);

  const chirp = useCallback((context: AudioContext, end = false, urgent = false) => {
    const output = gainRef.current;
    if (!output) return;
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const level = context.createGain();
    oscillator.type = urgent ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(end ? 520 : urgent ? 920 : 760, now);
    oscillator.frequency.exponentialRampToValueAtTime(end ? 420 : urgent ? 470 : 620, now + (urgent ? 0.18 : 0.11));
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(urgent ? 0.018 : 0.022, now + 0.015);
    level.gain.exponentialRampToValueAtTime(0.0001, now + (urgent ? 0.2 : 0.13));
    oscillator.connect(level);
    level.connect(output);
    oscillator.start(now);
    oscillator.stop(now + (urgent ? 0.21 : 0.14));

    if (urgent) {
      const sampleCount = Math.max(1, Math.floor(context.sampleRate * 0.12));
      const noiseBuffer = context.createBuffer(1, sampleCount, context.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let index = 0; index < sampleCount; index += 1) samples[index] = (Math.random() * 2 - 1) * (1 - index / sampleCount);
      const noise = context.createBufferSource();
      const highPass = context.createBiquadFilter();
      const noiseLevel = context.createGain();
      noise.buffer = noiseBuffer;
      highPass.type = 'highpass'; highPass.frequency.value = 900;
      noiseLevel.gain.setValueAtTime(0.0001, now);
      noiseLevel.gain.linearRampToValueAtTime(0.004, now + 0.025);
      noiseLevel.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      noise.connect(highPass); highPass.connect(noiseLevel); noiseLevel.connect(output);
      noise.start(now); noise.stop(now + 0.125);
    }
  }, []);

  const clearPlayback = useCallback(() => {
    if (sourceRef.current) {
      try { sourceRef.current.stop(); } catch { /* already stopped */ }
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    speechRef.current = null;
    setSpeaking(false);
  }, []);

  const finishCurrent = useCallback(() => {
    setSpeaking(false);
    setStatus('TRANSMISSION COMPLETE');
    const context = audioContextRef.current;
    if (context) chirp(context, true);
    if (finishTimerRef.current !== null) window.clearTimeout(finishTimerRef.current);
    finishTimerRef.current = window.setTimeout(onDismiss, 850);
  }, [chirp, onDismiss]);

  const playCurrent = useCallback(async () => {
    if (!item || !ready) return;
    if (!audioArmed) {
      setStatus('AUDIO OFF · CLICK TO ARM');
      return;
    }
    if (finishTimerRef.current !== null) window.clearTimeout(finishTimerRef.current);
    clearPlayback();
    try {
      const context = await audioGraph();
      const analyser = analyserRef.current;
      const filter = filterRef.current;
      const gain = gainRef.current;
      if (!analyser || !filter || !gain) throw new Error('AUDIO_GRAPH_UNAVAILABLE');
      gain.gain.setTargetAtTime(muted ? 0 : 0.92, context.currentTime, 0.025);
      chirp(context, false, item.speaker_type === 'civilian_sos');
      if (bufferRef.current) {
        const source = context.createBufferSource();
        source.buffer = bufferRef.current;
        source.connect(filterEnabled ? filter : analyser);
        source.onended = () => {
          if (sourceRef.current !== source) return;
          sourceRef.current = null;
          finishCurrent();
        };
        sourceRef.current = source;
        source.start();
        setSpeaking(true);
        setStatus('VOICE LINK ACTIVE');
        return;
      }
    } catch {
      // A browser speech fallback below remains available.
    }

    if (!('speechSynthesis' in window)) {
      setStatus('AUDIO UNAVAILABLE · CHECK BROWSER PERMISSIONS');
      return;
    }
    const script = response?.script || fallbackLine(item, hero);
    const utterance = new SpeechSynthesisUtterance(script);
    const gender = response?.speaker_gender ?? hero?.gender ?? 'Male';
    const browserProfile = hero?.browser_voice;
    utterance.rate = browserProfile?.rate ?? (gender === 'Male' ? 0.94 : 1.02);
    utterance.pitch = browserProfile?.pitch ?? (gender === 'Male' ? 0.82 : 1.04);
    const locale = hero?.voice_profile?.name?.slice(0, 5) || 'en-US';
    const browserVoice = await waitForBrowserVoice(gender, locale);
    if (!browserVoice) {
      setStatus(`NO VERIFIED ${gender.toUpperCase()} BROWSER VOICE · NEURAL VOICE REQUIRED`);
      return;
    }
    utterance.voice = browserVoice;
    utterance.onstart = () => { setSpeaking(true); setStatus('LOCAL VOICE ACTIVE'); };
    utterance.onboundary = () => setSpeaking(true);
    utterance.onend = finishCurrent;
    utterance.onerror = () => { setSpeaking(false); setStatus('PLAYBACK BLOCKED · TAP REPLAY'); };
    speechRef.current = utterance;
    speakFallbackRef.current = true;
    window.speechSynthesis.speak(utterance);
  }, [item, ready, audioArmed, clearPlayback, audioGraph, chirp, filterEnabled, muted, response, hero, finishCurrent]);

  useEffect(() => {
    if (!item) {
      setResponse(null); setReady(false); setSpeaking(false); setStatus('COMMS STANDBY');
      return;
    }
    let active = true;
    setResponse(null); setReady(false); setSpeaking(false); setStatus('FORMATTING INCOMING TRAFFIC');
    speakFallbackRef.current = false;
    bufferRef.current = null;
    void api.speak(item).then(async (result) => {
      if (!active) return;
      setResponse(result);
      if (result.audio_url) {
        speakFallbackRef.current = false;
        try {
          const audioResponse = await fetch(`${API_BASE_URL}${result.audio_url}`);
          if (!audioResponse.ok) throw new Error(`AUDIO_FETCH_${audioResponse.status}`);
          const bytes = await audioResponse.arrayBuffer();
          const context = audioContextRef.current ?? new AudioContext();
          bufferRef.current = await context.decodeAudioData(bytes.slice(0));
        } catch {
          bufferRef.current = null;
        }
      }
      if (!active) return;
      setReady(true);
      setStatus(result.audio_url && bufferRef.current ? 'NEURAL AUDIO READY' : 'LOCAL VOICE READY');
    }).catch(() => {
      if (!active) return;
      setResponse({
        hero_id: item.hero_id ?? null, hero: hero ?? null, speaker_type: item.speaker_type,
        speaker_gender: item.caller_gender ?? hero?.gender ?? 'Male',
        event_type: item.event_type, event_label: 'TACTICAL COMMS',
        script: fallbackLine(item, hero), audio_url: null, cache_id: null, audio_error: 'BACKEND_UNAVAILABLE',
      });
      setReady(true);
      setStatus('LOCAL VOICE READY');
    });
    return () => {
      active = false;
      clearPlayback();
      if (finishTimerRef.current !== null) window.clearTimeout(finishTimerRef.current);
    };
  }, [itemId, hero?.id]); // Each queue item loads once, then the player owns its lifecycle.

  useEffect(() => {
    if (ready && audioArmed) void playCurrent();
  }, [ready, audioArmed, itemId]); // Arm once; subsequent queue items play sequentially.

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    let alive = true;
    const draw = () => {
      if (!alive) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      context.strokeStyle = 'rgba(52, 211, 153, .14)';
      context.lineWidth = 1;
      for (let x = 0; x < width; x += 15) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke(); }
      for (let y = 5; y < height; y += 10) { context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke(); }
      const values = new Uint8Array(analyserRef.current?.fftSize ?? 1024);
      const activeAnalyser = analyserRef.current;
      if (speaking && activeAnalyser && !speakFallbackRef.current) activeAnalyser.getByteTimeDomainData(values);
      const mid = height / 2;
      const barCount = Math.max(12, Math.floor(width / 5));
      context.beginPath();
      context.strokeStyle = speaking ? '#f0cc5c' : 'rgba(52, 211, 153, .58)';
      context.shadowColor = '#d9a738';
      context.shadowBlur = speaking ? 8 : 2;
      context.lineWidth = 1.65;
      for (let index = 0; index < barCount; index += 1) {
        let amplitude = 0;
        if (speaking) {
          if (activeAnalyser && !speakFallbackRef.current) {
            const sourceIndex = Math.floor(index / barCount * values.length);
            amplitude = (values[sourceIndex] - 128) / 128;
          } else {
            const time = performance.now() / 1000;
            const envelope = 0.28 + 0.72 * Math.abs(Math.sin(time * 2.6 + index * 0.16));
            amplitude = Math.sin(time * 15 + index * 0.47) * envelope * 0.45;
          }
        } else {
          amplitude = Math.sin(performance.now() / 1200 + index * 0.12) * 0.025;
        }
        const x = (index / Math.max(1, barCount - 1)) * width;
        const y = mid - amplitude * (height * 0.39);
        if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
      }
      context.stroke();
      context.shadowBlur = 0;
      animationRef.current = requestAnimationFrame(draw);
    };
    draw();
    return () => { alive = false; cancelAnimationFrame(animationRef.current); };
  }, [speaking]);

  useEffect(() => {
    const source = sourceRef.current;
    const analyser = analyserRef.current;
    const filter = filterRef.current;
    if (source && analyser && filter && speaking && !speakFallbackRef.current) {
      try {
        source.disconnect();
        source.connect(filterEnabled ? filter : analyser);
      } catch {
        setStatus('AUDIO FILTER SWITCH FAILED · REPLAY');
      }
    }
  }, [filterEnabled, speaking]);

  useEffect(() => {
    const gain = gainRef.current;
    if (gain && audioContextRef.current) gain.gain.setTargetAtTime(muted ? 0 : 0.92, audioContextRef.current.currentTime, 0.025);
    if (speechRef.current) {
      if (muted) window.speechSynthesis.pause();
      else window.speechSynthesis.resume();
    }
  }, [muted]);

  const armAudio = () => {
    onAudioArmed();
    setStatus('AUDIO ARMED · CONNECTING');
  };

  const heroName = hero?.name ?? item?.display_label ?? 'TACTICAL COMMS';
  const callerName = item?.speaker_type === 'civilian_sos'
    ? (item.display_label || 'CIVILIAN SOS')
    : (hero?.callsign && !heroName.toLowerCase().includes(hero.callsign.toLowerCase())
        ? `${heroName} · ${hero.callsign}` : heroName);
  const eventLabel = item?.event_type === 'mission_complete' ? 'MISSION COMPLETE'
    : item?.event_type === 'status_update' ? 'FIELD STATUS'
      : item?.speaker_type === 'civilian_sos' ? 'DISTRESS SIGNAL' : 'EVACUATION ORDER';

  return (
    <div className={`comms-strip ${speaking ? 'is-speaking' : ''} ${item?.speaker_type === 'civilian_sos' ? 'civilian-caller' : ''}`}>
      <div className="comms-strip-avatar">
        {item?.speaker_type === 'civilian_sos'
          ? <span className="civilian-sos-emblem">SOS</span>
          : hero ? <HeroAvatar hero={hero} className="comms-strip-portrait" size={42} /> : <span className="comms-idle-emblem">∿</span>}
      </div>
      <canvas ref={canvasRef} className="comms-strip-wave" aria-label="Live audio waveform" />
      <div className="comms-strip-identity">
        <strong>{item ? callerName : 'COMMS STANDBY'}</strong>
        <small>{item ? `INCOMING · ${eventLabel} · ${status}` : 'NO ACTIVE TRANSMISSION · COMMAND CHANNEL READY'}</small>
      </div>
      <div className="comms-strip-controls">
        {!audioArmed && item && <button className="comms-arm" onClick={armAudio}>ENABLE AUDIO</button>}
        {item && <button aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted((value) => !value)}>{muted ? 'UNMUTE' : 'MUTE'}</button>}
        {item && <button aria-label={filterEnabled ? 'Disable radio filter' : 'Enable radio filter'} aria-pressed={filterEnabled} onClick={() => setFilterEnabled((value) => !value)}>{filterEnabled ? 'FILTER ON' : 'FILTER OFF'}</button>}
        {item && <button aria-label="Replay transmission" onClick={() => void playCurrent()} disabled={!ready}>REPLAY</button>}
        {item && <button aria-label="Dismiss transmission" onClick={onDismiss}>DISMISS</button>}
      </div>
    </div>
  );
}
