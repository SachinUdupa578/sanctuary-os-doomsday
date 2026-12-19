import React, { useState } from 'react';
import {
  Modal,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import { FieldProvider, useField } from './src/context/FieldContext';
import { COLORS } from './src/theme/tokens';
import { SubmitSosScreen } from './src/screens/SubmitSosScreen';
import { MyRouteScreen } from './src/screens/MyRouteScreen';
import { OutboxScreen } from './src/screens/OutboxScreen';
import { ResponderIncidentsScreen } from './src/screens/ResponderIncidentsScreen';
import { ReportHazardScreen } from './src/screens/ReportHazardScreen';
import { UpdateOccupancyScreen } from './src/screens/UpdateOccupancyScreen';

type Mode = 'civilian' | 'responder';
type CivilianTab = 'sos' | 'route' | 'outbox';
type ResponderTab = 'incidents' | 'hazard' | 'occupancy';

const FieldShell: React.FC = () => {
  const { connectionStatus, pendingOutboxCount, baseUrl, updateBaseUrl, stateVersion, scenarioGeneration } = useField();

  const [mode, setMode] = useState<Mode>('civilian');
  const [civTab, setCivTab] = useState<CivilianTab>('sos');
  const [respTab, setRespTab] = useState<ResponderTab>('incidents');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [urlDraft, setUrlDraft] = useState<string>('');

  const statusMeta =
    connectionStatus === 'online'
      ? { label: 'ONLINE', color: COLORS.safe, icon: 'wifi' as const }
      : connectionStatus === 'blackout'
      ? { label: 'COMMS BLACKOUT', color: COLORS.danger, icon: 'wifi-off' as const }
      : { label: 'OFFLINE', color: COLORS.warning, icon: 'cloud-off' as const };

  const openSettings = () => {
    setUrlDraft(baseUrl);
    setSettingsOpen(true);
  };

  const saveSettings = async () => {
    if (urlDraft.trim().length > 0) {
      await updateBaseUrl(urlDraft);
    }
    setSettingsOpen(false);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />

      {/* Persistent Top Status Pill */}
      <View style={styles.topBar}>
        <View style={styles.topLeft}>
          <Text style={styles.brand}>SANCTUARY FIELD</Text>
          <View style={[styles.statusBadge, { borderColor: statusMeta.color }]}>
            <Feather name={statusMeta.icon} size={11} color={statusMeta.color} />
            <Text style={[styles.statusText, { color: statusMeta.color }]}>{statusMeta.label}</Text>
          </View>
        </View>

        <View style={styles.topRight}>
          <TouchableOpacity
            style={styles.outboxPill}
            onPress={() => {
              setMode('civilian');
              setCivTab('outbox');
            }}
          >
            <Feather name="inbox" size={12} color={pendingOutboxCount > 0 ? COLORS.warning : COLORS.textMuted} />
            <Text style={[styles.outboxText, pendingOutboxCount > 0 && { color: COLORS.warning }]}>
              {pendingOutboxCount}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.settingsBtn} onPress={openSettings} accessibilityLabel="Backend Settings">
            <Feather name="settings" size={16} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Mode Switcher: CIVILIAN | RESPONDER */}
      <View style={styles.modeBar}>
        <TouchableOpacity
          style={[styles.modeBtn, mode === 'civilian' && styles.modeBtnActive]}
          onPress={() => setMode('civilian')}
        >
          <Text style={[styles.modeText, mode === 'civilian' && styles.modeTextActive]}>CIVILIAN</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.modeBtn, mode === 'responder' && styles.modeBtnActive]}
          onPress={() => setMode('responder')}
        >
          <Text style={[styles.modeText, mode === 'responder' && styles.modeTextActive]}>RESPONDER</Text>
        </TouchableOpacity>
        <Text style={styles.verText}>
          v{stateVersion} · g{scenarioGeneration}
        </Text>
      </View>

      {/* Active Screen */}
      <View style={{ flex: 1 }}>
        {mode === 'civilian' ? (
          civTab === 'sos' ? (
            <SubmitSosScreen onSubmitted={() => setCivTab('route')} />
          ) : civTab === 'route' ? (
            <MyRouteScreen />
          ) : (
            <OutboxScreen />
          )
        ) : respTab === 'incidents' ? (
          <ResponderIncidentsScreen />
        ) : respTab === 'hazard' ? (
          <ReportHazardScreen />
        ) : (
          <UpdateOccupancyScreen />
        )}
      </View>

      {/* Bottom Tab Bar */}
      <View style={styles.bottomTabs}>
        {mode === 'civilian' ? (
          <>
            <TouchableOpacity style={styles.tabBtn} onPress={() => setCivTab('sos')}>
              <Feather name="alert-octagon" size={18} color={civTab === 'sos' ? COLORS.primaryLime : COLORS.textMuted} />
              <Text style={[styles.tabLabel, civTab === 'sos' && styles.tabLabelActive]}>Submit SOS</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.tabBtn} onPress={() => setCivTab('route')}>
              <Feather name="navigation" size={18} color={civTab === 'route' ? COLORS.primaryLime : COLORS.textMuted} />
              <Text style={[styles.tabLabel, civTab === 'route' && styles.tabLabelActive]}>My Route</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.tabBtn} onPress={() => setCivTab('outbox')}>
              <Feather name="inbox" size={18} color={civTab === 'outbox' ? COLORS.primaryLime : COLORS.textMuted} />
              <Text style={[styles.tabLabel, civTab === 'outbox' && styles.tabLabelActive]}>
                Outbox ({pendingOutboxCount})
              </Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity style={styles.tabBtn} onPress={() => setRespTab('incidents')}>
              <Feather name="list" size={18} color={respTab === 'incidents' ? COLORS.primaryLime : COLORS.textMuted} />
              <Text style={[styles.tabLabel, respTab === 'incidents' && styles.tabLabelActive]}>Incidents</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.tabBtn} onPress={() => setRespTab('hazard')}>
              <Feather
                name="alert-triangle"
                size={18}
                color={respTab === 'hazard' ? COLORS.primaryLime : COLORS.textMuted}
              />
              <Text style={[styles.tabLabel, respTab === 'hazard' && styles.tabLabelActive]}>Hazard</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.tabBtn} onPress={() => setRespTab('occupancy')}>
              <Feather name="home" size={18} color={respTab === 'occupancy' ? COLORS.primaryLime : COLORS.textMuted} />
              <Text style={[styles.tabLabel, respTab === 'occupancy' && styles.tabLabelActive]}>Occupancy</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Live Backend IP Settings Modal */}
      <Modal visible={settingsOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>BACKEND CONNECTION</Text>
            <Text style={styles.modalSub}>
              Enter the laptop LAN IP & port (never localhost on a physical phone).
            </Text>
            <TextInput
              style={styles.modalInput}
              value={urlDraft}
              onChangeText={setUrlDraft}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="http://192.168.1.100:8000"
              placeholderTextColor={COLORS.textSubtle}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setSettingsOpen(false)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSave} onPress={() => void saveSettings()}>
                <Text style={styles.modalSaveText}>Save & Reconnect</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default function App() {
  return (
    <FieldProvider>
      <FieldShell />
    </FieldProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.background, paddingTop: 28 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: COLORS.backgroundElevated,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brand: { color: COLORS.text, fontWeight: '900', fontSize: 14, letterSpacing: 1 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  statusText: { fontSize: 10, fontWeight: '800' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  outboxPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.panel,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  outboxText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800' },
  settingsBtn: { padding: 6 },
  modeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: COLORS.backgroundElevated,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modeBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: COLORS.panel,
  },
  modeBtnActive: { borderColor: COLORS.primaryLime, backgroundColor: COLORS.primaryLime },
  modeText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800' },
  modeTextActive: { color: COLORS.background },
  verText: { marginLeft: 'auto', color: COLORS.textSubtle, fontSize: 11, fontWeight: '700' },
  bottomTabs: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.backgroundElevated,
    paddingVertical: 8,
  },
  tabBtn: { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  tabLabelActive: { color: COLORS.primaryLime },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 18,
  },
  modalTitle: { color: COLORS.text, fontWeight: '900', fontSize: 16 },
  modalSub: { color: COLORS.textMuted, fontSize: 12, marginTop: 4, marginBottom: 12 },
  modalInput: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    color: COLORS.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
  modalCancel: { paddingHorizontal: 14, paddingVertical: 8 },
  modalCancelText: { color: COLORS.textMuted, fontWeight: '700' },
  modalSave: { backgroundColor: COLORS.primaryLime, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  modalSaveText: { color: COLORS.background, fontWeight: '900' },
});
