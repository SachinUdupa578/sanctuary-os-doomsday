import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { API_BASE_URL } from './api';

export interface MobileHero {
  id: string; name: string; alias: string; callsign?: string | null; role: string;
  voice_vibe?: string; gender?: 'Male' | 'Female'; avatar_path: string; strengths: string[]; active_task_count: number;
  browser_voice?: { rate: number; pitch: number };
}

function initials(name: string) {
  const words = name.replace(/^(Magister|Captain|Commander|Director)\s+/i, '').split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || 'OS';
}

export default function HeroAvatar({ hero, style }: { hero: Pick<MobileHero, 'id' | 'name' | 'avatar_path'>; style?: ViewStyle }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [hero.id, hero.avatar_path, API_BASE_URL]);
  const uri = `${API_BASE_URL}/assets/heroes/${hero.id}.png`;
  return <View style={[styles.frame, style]}>
    {!failed ? <Image source={{ uri }} style={styles.image} resizeMode="cover" onError={() => setFailed(true)} />
      : <View style={styles.fallback}><Text style={styles.initials}>{initials(hero.name)}</Text></View>}
    <View pointerEvents="none" style={styles.scanlines} />
  </View>;
}

const styles = StyleSheet.create({
  frame: { width: 76, height: 76, borderRadius: 44, overflow: 'hidden', borderWidth: 1.5, borderColor: '#d9a738', backgroundColor: '#051712', alignItems: 'center', justifyContent: 'center', shadowColor: '#d9a738', shadowRadius: 12, shadowOpacity: .55, shadowOffset: { width: 0, height: 0 }, elevation: 7 },
  image: { width: '100%', height: '100%' },
  fallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: '#123528' },
  initials: { color: '#f0cc5c', fontWeight: '900', fontSize: 20, textShadowColor: '#34d399', textShadowRadius: 8 },
  scanlines: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 40, backgroundColor: 'rgba(240,204,92,.035)', borderWidth: 0 },
});
