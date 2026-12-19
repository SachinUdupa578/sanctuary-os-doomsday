import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { Feather } from '@expo/vector-icons';
import { useField } from '../context/FieldContext';
import { COLORS, ZONE_STATUS_META } from '../theme/tokens';
import type { SupplyNeed } from '../types/api';

const FALLBACK_ZONES = [
  { id: 'Z1', name: 'Northgate Haven', x: 150, y: 120, effective_status: 'safe' as const },
  { id: 'Z2', name: 'Civic Plaza', x: 400, y: 140, effective_status: 'safe' as const },
  { id: 'Z3', name: 'Riverbend Crossing', x: 260, y: 320, effective_status: 'warning' as const },
  { id: 'Z4', name: 'Eastside Depot', x: 680, y: 180, effective_status: 'safe' as const },
  { id: 'Z5', name: 'Core Reactor Rift', x: 500, y: 400, effective_status: 'dangerous' as const },
  { id: 'Z6', name: 'West Docks', x: 140, y: 540, effective_status: 'warning' as const },
  { id: 'Z7', name: 'Southbridge Hub', x: 420, y: 620, effective_status: 'safe' as const },
  { id: 'Z8', name: 'Harbor Sanctuary', x: 800, y: 460, effective_status: 'safe' as const },
  { id: 'Z9', name: 'Old Rail Yard', x: 660, y: 600, effective_status: 'warning' as const },
  { id: 'Z10', name: 'Isolated Outpost', x: 920, y: 560, effective_status: 'warning' as const },
];

const SUPPLY_OPTIONS: SupplyNeed[] = ['none', 'food', 'energy', 'medical', 'all'];

export const SubmitSosScreen: React.FC<{ onSubmitted?: () => void }> = ({ onSubmitted }) => {
  const { snapshot, enqueueOrSend } = useField();
  const zones = snapshot?.zones && snapshot.zones.length > 0 ? snapshot.zones : FALLBACK_ZONES;

  const [zoneId, setZoneId] = useState<string>('Z6');
  const [groupSize, setGroupSize] = useState<string>('5');
  const [injuryLevel, setInjuryLevel] = useState<number>(2);
  const [mobilityLimit, setMobilityLimit] = useState<boolean>(false);
  const [supplyNeed, setSupplyNeed] = useState<SupplyNeed>('medical');
  const [note, setNote] = useState<string>('');
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'queued' | 'error'; text: string } | null>(null);

  const handleUseGps = async () => {
    setGpsStatus('Requesting demo GPS...');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGpsStatus('GPS permission denied — select zone manually.');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      // Deterministic demo mapping from fractional lat/lon to 1000x640 sector grid
      const normX = Math.abs((loc.coords.longitude * 1000) % 1000);
      const normY = Math.abs((loc.coords.latitude * 640) % 640);
      let nearest = zones[0];
      let bestDist = Infinity;
      for (const z of zones) {
        const d = Math.hypot(z.x - normX, z.y - normY);
        if (d < bestDist) {
          bestDist = d;
          nearest = z;
        }
      }
      if (nearest) {
        setZoneId(nearest.id);
        setGpsStatus(`Demo GPS mapped to ${nearest.id} (${nearest.name})`);
      }
    } catch {
      setGpsStatus('GPS unavailable — select zone manually.');
    }
  };

  const handleSubmit = async () => {
    const parsedSize = Math.max(1, Math.min(500, parseInt(groupSize, 10) || 1));
    setSubmitting(true);
    setFeedback(null);

    const res = await enqueueOrSend('/api/sos', {
      zone_id: zoneId,
      group_size: parsedSize,
      injury_level: injuryLevel,
      mobility_limit: mobilityLimit ? 1 : 0,
      supply_need: supplyNeed,
      note: note.trim(),
    });

    setSubmitting(false);
    if (res.ok) {
      setFeedback({ type: 'success', text: 'SOS transmitted and assigned! Switching to Route view...' });
      setNote('');
      onSubmitted?.();
    } else if (res.queued) {
      setFeedback({ type: 'queued', text: 'QUEUED (OFFLINE) — Will auto-sync when comms return.' });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to send SOS.' });
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>SUBMIT EMERGENCY SOS</Text>
      <Text style={styles.subtitle}>Select your sector zone and group condition. Works offline via Outbox.</Text>

      {/* Optional Demo GPS Button */}
      <TouchableOpacity style={styles.gpsBtn} onPress={handleUseGps}>
        <Feather name="crosshair" size={16} color={COLORS.info} />
        <Text style={styles.gpsBtnText}>Use Demo GPS → Nearest Zone</Text>
      </TouchableOpacity>
      {gpsStatus && <Text style={styles.gpsHint}>{gpsStatus}</Text>}

      {/* Zone Picker */}
      <Text style={styles.label}>CURRENT SECTOR ZONE</Text>
      <View style={styles.zoneGrid}>
        {zones.map((z) => {
          const meta = ZONE_STATUS_META[z.effective_status];
          const selected = zoneId === z.id;
          return (
            <TouchableOpacity
              key={z.id}
              style={[styles.zoneCard, selected && styles.zoneCardSelected]}
              onPress={() => setZoneId(z.id)}
            >
              <View style={styles.zoneTop}>
                <Text style={styles.zoneId}>{z.id}</Text>
                <View style={[styles.badge, { borderColor: meta.color }]}>
                  <Feather name={meta.icon} size={10} color={meta.color} />
                  <Text style={[styles.badgeText, { color: meta.color }]}>{meta.label}</Text>
                </View>
              </View>
              <Text style={styles.zoneName} numberOfLines={1}>
                {z.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Group Size & Injury Level */}
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>GROUP SIZE (1–500)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={groupSize}
            onChangeText={setGroupSize}
            placeholder="5"
            placeholderTextColor={COLORS.textSubtle}
          />
        </View>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={styles.label}>MOBILITY IMPAIRED</Text>
          <View style={styles.switchRow}>
            <Switch
              value={mobilityLimit}
              onValueChange={setMobilityLimit}
              trackColor={{ false: COLORS.border, true: COLORS.primaryLime }}
              thumbColor={COLORS.text}
            />
            <Text style={styles.switchText}>{mobilityLimit ? 'YES' : 'NO'}</Text>
          </View>
        </View>
      </View>

      {/* Injury Level (0-3) */}
      <Text style={styles.label}>INJURY LEVEL (0 NONE — 3 CRITICAL)</Text>
      <View style={styles.chipRow}>
        {[0, 1, 2, 3].map((lvl) => (
          <TouchableOpacity
            key={lvl}
            style={[styles.chip, injuryLevel === lvl && styles.chipActive]}
            onPress={() => setInjuryLevel(lvl)}
          >
            <Text style={[styles.chipText, injuryLevel === lvl && styles.chipTextActive]}>
              {lvl === 0 ? '0 · NONE' : lvl === 1 ? '1 · MINOR' : lvl === 2 ? '2 · MOD' : '3 · CRIT'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Supply Need */}
      <Text style={styles.label}>SUPPLY NEED</Text>
      <View style={styles.chipRow}>
        {SUPPLY_OPTIONS.map((sup) => (
          <TouchableOpacity
            key={sup}
            style={[styles.chip, supplyNeed === sup && styles.chipActive]}
            onPress={() => setSupplyNeed(sup)}
          >
            <Text style={[styles.chipText, supplyNeed === sup && styles.chipTextActive]}>
              {sup.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Note */}
      <Text style={styles.label}>SITUATION NOTE (OPTIONAL)</Text>
      <TextInput
        style={[styles.input, { height: 72, textAlignVertical: 'top' }]}
        multiline
        value={note}
        onChangeText={setNote}
        placeholder="Describe hazards, trapped civilians, or injuries..."
        placeholderTextColor={COLORS.textSubtle}
      />

      {feedback && (
        <View
          style={[
            styles.feedbackBox,
            {
              borderColor:
                feedback.type === 'success'
                  ? COLORS.safe
                  : feedback.type === 'queued'
                  ? COLORS.warning
                  : COLORS.danger,
            },
          ]}
        >
          <Text
            style={{
              color:
                feedback.type === 'success'
                  ? COLORS.safe
                  : feedback.type === 'queued'
                  ? COLORS.warning
                  : COLORS.danger,
              fontWeight: '700',
              fontSize: 13,
            }}
          >
            {feedback.text}
          </Text>
        </View>
      )}

      {/* Primary Action: SEND SOS */}
      <TouchableOpacity style={styles.sendBtn} onPress={handleSubmit} disabled={submitting}>
        {submitting ? (
          <ActivityIndicator color={COLORS.background} />
        ) : (
          <>
            <Feather name="alert-octagon" size={20} color={COLORS.background} />
            <Text style={styles.sendBtnText}>SEND SOS</Text>
          </>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, paddingBottom: 36 },
  title: { color: COLORS.text, fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  subtitle: { color: COLORS.textMuted, fontSize: 13, marginTop: 4, marginBottom: 14 },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.info,
    backgroundColor: 'rgba(56,189,248,0.1)',
    borderRadius: 8,
    paddingVertical: 10,
    marginBottom: 8,
  },
  gpsBtnText: { color: COLORS.info, fontWeight: '700', fontSize: 13 },
  gpsHint: { color: COLORS.textMuted, fontSize: 12, marginBottom: 12, textAlign: 'center' },
  label: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 12, marginBottom: 6 },
  zoneGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  zoneCard: {
    width: '48.5%',
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 10,
  },
  zoneCardSelected: {
    borderColor: COLORS.primaryLime,
    backgroundColor: COLORS.panelRaised,
  },
  zoneTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  zoneId: { color: COLORS.text, fontWeight: '800', fontSize: 14 },
  zoneName: { color: COLORS.textMuted, fontSize: 12 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2 },
  badgeText: { fontSize: 9, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12, marginTop: 4 },
  input: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    color: COLORS.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  switchText: { color: COLORS.text, fontWeight: '700', fontSize: 13 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.panel,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipActive: { borderColor: COLORS.primaryLime, backgroundColor: COLORS.primaryLime },
  chipText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: COLORS.background },
  feedbackBox: { borderWidth: 1, borderRadius: 8, padding: 12, marginTop: 14, backgroundColor: COLORS.panel },
  sendBtn: {
    marginTop: 18,
    backgroundColor: COLORS.primaryLime,
    borderRadius: 10,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  sendBtnText: { color: COLORS.background, fontSize: 17, fontWeight: '900', letterSpacing: 1 },
});
