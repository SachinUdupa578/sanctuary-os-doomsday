import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useField } from '../context/FieldContext';
import { COLORS } from '../theme/tokens';

export const OutboxScreen: React.FC = () => {
  const { outbox, flushOutboxNow, resubmitStaleItem, removeOutboxItem, scenarioGeneration } = useField();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>OFFLINE OUTBOX</Text>
          <Text style={styles.subtitle}>FIFO auto-sync when online · Gen {scenarioGeneration}</Text>
        </View>
        <TouchableOpacity style={styles.syncBtn} onPress={() => void flushOutboxNow()}>
          <Feather name="refresh-cw" size={14} color={COLORS.background} />
          <Text style={styles.syncBtnText}>Sync Now</Text>
        </TouchableOpacity>
      </View>

      {outbox.length === 0 ? (
        <View style={styles.emptyCard}>
          <Feather name="check-circle" size={28} color={COLORS.safe} />
          <Text style={styles.emptyText}>Outbox is empty. All field transmissions are synced.</Text>
        </View>
      ) : (
        outbox.map((item) => {
          const isStale = item.error_code === 'STALE_GENERATION';
          const statusColor =
            item.status === 'synced'
              ? COLORS.safe
              : item.status === 'failed'
              ? COLORS.danger
              : COLORS.warning;

          return (
            <View key={item.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.pathText}>
                  {item.method} {item.path}
                </Text>
                <View style={[styles.badge, { borderColor: statusColor }]}>
                  <Text style={[styles.badgeText, { color: statusColor }]}>{item.status.toUpperCase()}</Text>
                </View>
              </View>

              <Text style={styles.metaText}>
                gen: {item.scenario_generation} · attempts: {item.attempts} · key: {item.idempotency_key.slice(0, 8)}
              </Text>

              {item.last_error && (
                <Text style={styles.errText}>
                  {item.error_code ? `[${item.error_code}] ` : ''}
                  {item.last_error}
                </Text>
              )}

              <View style={styles.actionsRow}>
                {isStale && (
                  <TouchableOpacity
                    style={styles.resubmitBtn}
                    onPress={() => void resubmitStaleItem(item.id)}
                  >
                    <Text style={styles.resubmitBtnText}>Resubmit to Current World</Text>
                  </TouchableOpacity>
                )}
                {item.status === 'synced' && (
                  <TouchableOpacity style={styles.clearBtn} onPress={() => void removeOutboxItem(item.id)}>
                    <Text style={styles.clearBtnText}>Dismiss</Text>
                  </TouchableOpacity>
                )}
              </View>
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
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  title: { color: COLORS.text, fontSize: 22, fontWeight: '800', letterSpacing: 1 },
  subtitle: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primaryLime,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  syncBtnText: { color: COLORS.background, fontWeight: '800', fontSize: 12 },
  emptyCard: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: { color: COLORS.textMuted, fontSize: 13, textAlign: 'center' },
  card: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pathText: { color: COLORS.text, fontWeight: '800', fontSize: 13 },
  badge: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { fontSize: 10, fontWeight: '800' },
  metaText: { color: COLORS.textSubtle, fontSize: 11, marginTop: 6 },
  errText: { color: COLORS.danger, fontSize: 12, marginTop: 6, fontWeight: '600' },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  resubmitBtn: { backgroundColor: COLORS.warning, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  resubmitBtnText: { color: COLORS.background, fontWeight: '800', fontSize: 12 },
  clearBtn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
  clearBtnText: { color: COLORS.textMuted, fontSize: 12 },
});
