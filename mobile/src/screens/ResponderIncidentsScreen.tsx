import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { MobileApiError, mobileApi } from '../api/client';
import { useField } from '../context/FieldContext';
import { COLORS, PRIORITY_META } from '../theme/tokens';
import type { AssignmentStatus } from '../types/api';

export const ResponderIncidentsScreen: React.FC = () => {
  const { snapshot, stateVersion, scenarioGeneration, refreshNow } = useField();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const assignments = (snapshot?.assignments ?? []).filter(
    (a) => a.status === 'assigned' || a.status === 'en_route' || a.status === 'no_route',
  );
  const sosList = snapshot?.sos_reports ?? [];

  const handleTransition = async (assignmentId: string, nextStatus: AssignmentStatus) => {
    setBusyId(assignmentId);
    setErrorMsg(null);
    try {
      await mobileApi.updateAssignment(assignmentId, nextStatus, stateVersion, scenarioGeneration);
      await refreshNow();
    } catch (err) {
      if (err instanceof MobileApiError) {
        setErrorMsg(`[${err.code}] ${err.message}`);
        if (err.code === 'STATE_CONFLICT') {
          await refreshNow();
        }
      } else {
        setErrorMsg('Failed to update assignment.');
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>ASSIGNED INCIDENTS</Text>
      <Text style={styles.subtitle}>Tap to advance field response status (`assigned → en_route → arrived`).</Text>

      {errorMsg && (
        <View style={styles.errBanner}>
          <Text style={styles.errText}>{errorMsg}</Text>
        </View>
      )}

      {assignments.length === 0 ? (
        <View style={styles.emptyCard}>
          <Feather name="check-square" size={28} color={COLORS.safe} />
          <Text style={styles.emptyText}>No active field assignments.</Text>
        </View>
      ) : (
        assignments.map((asg) => {
          const sos = sosList.find((s) => s.id === asg.sos_id);
          const pMeta = sos ? PRIORITY_META[sos.effective_priority] : PRIORITY_META.routine;
          const isBusy = busyId === asg.id;

          return (
            <View key={asg.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.asgId}>
                  {asg.id} · {sos?.zone_id ?? '—'} ({asg.group_size} ppl)
                </Text>
                <View style={[styles.badge, { borderColor: pMeta.color }]}>
                  <Feather name={pMeta.icon} size={10} color={pMeta.color} />
                  <Text style={[styles.badgeText, { color: pMeta.color }]}>{pMeta.label}</Text>
                </View>
              </View>

              <Text style={styles.routeText}>
                {asg.status === 'no_route'
                  ? 'NO FEASIBLE ROUTE'
                  : `Shelter ${asg.shelter_id} · Path: ${asg.route_path.join(' → ')}`}
              </Text>

              {asg.status === 'assigned' && (
                <TouchableOpacity
                  style={styles.enRouteBtn}
                  disabled={isBusy}
                  onPress={() => void handleTransition(asg.id, 'en_route')}
                >
                  {isBusy ? (
                    <ActivityIndicator color={COLORS.background} />
                  ) : (
                    <Text style={styles.btnDarkText}>MARK EN ROUTE</Text>
                  )}
                </TouchableOpacity>
              )}

              {asg.status === 'en_route' && (
                <TouchableOpacity
                  style={styles.arriveBtn}
                  disabled={isBusy}
                  onPress={() => void handleTransition(asg.id, 'arrived')}
                >
                  {isBusy ? (
                    <ActivityIndicator color={COLORS.background} />
                  ) : (
                    <Text style={styles.btnDarkText}>CONFIRM ARRIVAL</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          );
        })
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, paddingBottom: 36 },
  title: { color: COLORS.text, fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  subtitle: { color: COLORS.textMuted, fontSize: 12, marginTop: 4, marginBottom: 14 },
  errBanner: {
    borderWidth: 1,
    borderColor: COLORS.danger,
    backgroundColor: 'rgba(255,42,75,0.14)',
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  errText: { color: COLORS.danger, fontSize: 12, fontWeight: '700' },
  emptyCard: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: { color: COLORS.textMuted, fontSize: 13 },
  card: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 14,
    marginBottom: 12,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  asgId: { color: COLORS.text, fontWeight: '800', fontSize: 15 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { fontSize: 10, fontWeight: '800' },
  routeText: { color: COLORS.textMuted, fontSize: 13, marginTop: 8, marginBottom: 12 },
  enRouteBtn: { backgroundColor: COLORS.primaryLime, borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  arriveBtn: { backgroundColor: COLORS.safe, borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  btnDarkText: { color: COLORS.background, fontWeight: '900', fontSize: 14, letterSpacing: 0.8 },
});
