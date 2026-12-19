import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MobileApiError, mobileApi } from '../api/client';
import { useField } from '../context/FieldContext';
import { COLORS } from '../theme/tokens';

export const UpdateOccupancyScreen: React.FC = () => {
  const { snapshot, stateVersion, scenarioGeneration, refreshNow } = useField();
  const shelters = snapshot?.shelters ?? [];

  const [shelterId, setShelterId] = useState<string>('SH1');
  const [deltaStr, setDeltaStr] = useState<string>('1');
  const [reason, setReason] = useState<string>('Field headcount correction');
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleApply = async (sign: 1 | -1) => {
    const absVal = Math.max(1, parseInt(deltaStr, 10) || 1);
    const delta = sign * absVal;
    setBusy(true);
    setFeedback(null);
    try {
      await mobileApi.updateShelterOccupancy(shelterId, delta, reason, stateVersion, scenarioGeneration);
      await refreshNow();
      setFeedback({ ok: true, text: `Updated ${shelterId} occupancy by ${delta > 0 ? `+${delta}` : delta}.` });
    } catch (err) {
      if (err instanceof MobileApiError) {
        setFeedback({ ok: false, text: `[${err.code}] ${err.message}` });
        if (err.code === 'STATE_CONFLICT') {
          await refreshNow();
        }
      } else {
        setFeedback({ ok: false, text: 'Failed to update shelter occupancy.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>SHELTER OCCUPANCY</Text>
      <Text style={styles.subtitle}>Adjust physical headcount (`PATCH /api/shelters/&#123;id&#125;/occupancy`).</Text>

      <Text style={styles.label}>SELECT SHELTER</Text>
      {shelters.map((sh) => (
        <TouchableOpacity
          key={sh.id}
          style={[styles.shelterCard, shelterId === sh.id && styles.shelterCardActive]}
          onPress={() => setShelterId(sh.id)}
        >
          <View style={styles.rowBetween}>
            <Text style={styles.shelterName}>
              {sh.id} · {sh.name}
            </Text>
            <Text style={styles.shelterStat}>
              Occ {sh.occupancy} / {sh.capacity} ({sh.available_capacity} free)
            </Text>
          </View>
        </TouchableOpacity>
      ))}

      <Text style={styles.label}>OCCUPANCY DELTA (INTEGER)</Text>
      <TextInput
        style={styles.input}
        keyboardType="numeric"
        value={deltaStr}
        onChangeText={setDeltaStr}
      />

      <Text style={styles.label}>REASON</Text>
      <TextInput
        style={styles.input}
        value={reason}
        onChangeText={setReason}
        placeholder="Manual headcount correction"
        placeholderTextColor={COLORS.textSubtle}
      />

      {feedback && (
        <View style={[styles.feedbackBox, { borderColor: feedback.ok ? COLORS.safe : COLORS.danger }]}>
          <Text style={{ color: feedback.ok ? COLORS.safe : COLORS.danger, fontWeight: '700', fontSize: 12 }}>
            {feedback.text}
          </Text>
        </View>
      )}

      <View style={styles.btnRow}>
        <TouchableOpacity style={styles.addBtn} disabled={busy} onPress={() => void handleApply(1)}>
          {busy ? <ActivityIndicator color={COLORS.background} /> : <Text style={styles.btnText}>+ ADD</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.subBtn} disabled={busy} onPress={() => void handleApply(-1)}>
          {busy ? <ActivityIndicator color={COLORS.background} /> : <Text style={styles.btnText}>- SUBTRACT</Text>}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, paddingBottom: 36 },
  title: { color: COLORS.text, fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  subtitle: { color: COLORS.textMuted, fontSize: 12, marginTop: 4, marginBottom: 14 },
  label: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 12, marginBottom: 6 },
  shelterCard: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  shelterCardActive: { borderColor: COLORS.primaryLime, backgroundColor: COLORS.panelRaised },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  shelterName: { color: COLORS.text, fontWeight: '800', fontSize: 14 },
  shelterStat: { color: COLORS.textMuted, fontSize: 12 },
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
  feedbackBox: { borderWidth: 1, borderRadius: 8, padding: 12, marginTop: 14, backgroundColor: COLORS.panel },
  btnRow: { flexDirection: 'row', gap: 12, marginTop: 18 },
  addBtn: { flex: 1, backgroundColor: COLORS.safe, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  subBtn: { flex: 1, backgroundColor: COLORS.warning, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  btnText: { color: COLORS.background, fontWeight: '900', fontSize: 14 },
});
