import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useField } from '../context/FieldContext';
import { COLORS } from '../theme/tokens';

const HAZARD_TYPES = ['collapse', 'flooding', 'fire', 'radiation', 'temporal_distortion'];

export const ReportHazardScreen: React.FC = () => {
  const { snapshot, enqueueOrSend } = useField();
  const zones = snapshot?.zones ?? [];
  const roads = snapshot?.roads ?? [];

  const [zoneId, setZoneId] = useState<string>('Z4');
  const [roadId, setRoadId] = useState<string>('');
  const [hazardType, setHazardType] = useState<string>('collapse');
  const [severity, setSeverity] = useState<number>(4);
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'queued' | 'error'; text: string } | null>(null);

  const handleSubmit = async () => {
    setSubmitting(true);
    setFeedback(null);
    const res = await enqueueOrSend('/api/reports/hazard', {
      zone_id: zoneId,
      road_id: roadId || null,
      hazard_type: hazardType,
      severity,
      note: note.trim(),
    });
    setSubmitting(false);

    if (res.ok) {
      setFeedback({ type: 'success', text: 'SUBMITTED · PENDING COORDINATOR APPROVAL' });
      setNote('');
    } else if (res.queued) {
      setFeedback({ type: 'queued', text: 'QUEUED (OFFLINE) — Will submit when comms return.' });
    } else {
      setFeedback({ type: 'error', text: res.error || 'Failed to submit hazard report.' });
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>REPORT FIELD HAZARD</Text>
      <Text style={styles.subtitle}>Reports enter PENDING COORDINATOR APPROVAL before altering routes.</Text>

      <Text style={styles.label}>ZONE ID</Text>
      <View style={styles.chipRow}>
        {(zones.length > 0 ? zones.map((z) => z.id) : ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6', 'Z7', 'Z8', 'Z9', 'Z10']).map(
          (id) => (
            <TouchableOpacity
              key={id}
              style={[styles.chip, zoneId === id && styles.chipActive]}
              onPress={() => setZoneId(id)}
            >
              <Text style={[styles.chipText, zoneId === id && styles.chipTextActive]}>{id}</Text>
            </TouchableOpacity>
          ),
        )}
      </View>

      <Text style={styles.label}>AFFECTED ROAD (OPTIONAL)</Text>
      <View style={styles.chipRow}>
        <TouchableOpacity
          style={[styles.chip, roadId === '' && styles.chipActive]}
          onPress={() => setRoadId('')}
        >
          <Text style={[styles.chipText, roadId === '' && styles.chipTextActive]}>NONE</Text>
        </TouchableOpacity>
        {roads.map((r) => (
          <TouchableOpacity
            key={r.id}
            style={[styles.chip, roadId === r.id && styles.chipActive]}
            onPress={() => setRoadId(r.id)}
          >
            <Text style={[styles.chipText, roadId === r.id && styles.chipTextActive]}>{r.id}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.label}>HAZARD TYPE</Text>
      <View style={styles.chipRow}>
        {HAZARD_TYPES.map((ht) => (
          <TouchableOpacity
            key={ht}
            style={[styles.chip, hazardType === ht && styles.chipActive]}
            onPress={() => setHazardType(ht)}
          >
            <Text style={[styles.chipText, hazardType === ht && styles.chipTextActive]}>{ht.toUpperCase()}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.label}>SEVERITY (1–5)</Text>
      <View style={styles.chipRow}>
        {[1, 2, 3, 4, 5].map((sev) => (
          <TouchableOpacity
            key={sev}
            style={[styles.chip, severity === sev && styles.chipActive]}
            onPress={() => setSeverity(sev)}
          >
            <Text style={[styles.chipText, severity === sev && styles.chipTextActive]}>{sev}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.label}>FIELD NOTE</Text>
      <TextInput
        style={[styles.input, { height: 72, textAlignVertical: 'top' }]}
        multiline
        value={note}
        onChangeText={setNote}
        placeholder="Road surface collapsed, debris blocking..."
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
              fontWeight: '800',
              fontSize: 12,
            }}
          >
            {feedback.text}
          </Text>
        </View>
      )}

      <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit} disabled={submitting}>
        {submitting ? (
          <ActivityIndicator color={COLORS.background} />
        ) : (
          <>
            <Feather name="alert-triangle" size={18} color={COLORS.background} />
            <Text style={styles.submitBtnText}>SUBMIT HAZARD REPORT</Text>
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
  subtitle: { color: COLORS.textMuted, fontSize: 12, marginTop: 4, marginBottom: 12 },
  label: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginTop: 12, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.panel,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  chipActive: { borderColor: COLORS.primaryLime, backgroundColor: COLORS.primaryLime },
  chipText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: COLORS.background },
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
  submitBtn: {
    marginTop: 18,
    backgroundColor: COLORS.warning,
    borderRadius: 10,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitBtnText: { color: COLORS.background, fontSize: 15, fontWeight: '900', letterSpacing: 0.8 },
});
