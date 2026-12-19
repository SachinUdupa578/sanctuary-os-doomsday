import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import { useField } from '../context/FieldContext';
import { COLORS } from '../theme/tokens';

export const MyRouteScreen: React.FC = () => {
  const { snapshot, activeSosId, cachedRoute, connectionStatus, rerouteBanner, dismissRerouteBanner } = useField();

  const isStale = connectionStatus !== 'online';
  const liveSos = activeSosId ? snapshot?.sos_reports.find((s) => s.id === activeSosId) : snapshot?.sos_reports[0];
  const liveAssignment = liveSos ? snapshot?.assignments.find((a) => a.sos_id === liveSos.id) : undefined;
  const liveShelter = liveAssignment?.shelter_id
    ? snapshot?.shelters.find((sh) => sh.id === liveAssignment.shelter_id)
    : undefined;

  const displayAssignment = !isStale && liveAssignment ? liveAssignment : cachedRoute?.assignment ?? liveAssignment;
  const displayShelterName =
    !isStale && liveShelter ? liveShelter.name : cachedRoute?.shelter_name ?? displayAssignment?.shelter_id ?? '—';

  const isNoRoute =
    liveSos?.status === 'unroutable' || displayAssignment?.status === 'no_route';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>MY EVACUATION ROUTE</Text>

      {/* Stale / Offline Cache Banner */}
      {isStale && (
        <View style={styles.staleBanner}>
          <Feather name="wifi-off" size={18} color={COLORS.warning} />
          <View style={{ flex: 1 }}>
            <Text style={styles.staleTitle}>
              STALE / CACHED ({connectionStatus === 'blackout' ? 'COMMS BLACKOUT 503' : 'OFFLINE'})
            </Text>
            <Text style={styles.staleSub}>
              {cachedRoute
                ? `Last verified at state_version ${cachedRoute.state_version} (${new Date(
                    cachedRoute.saved_at,
                  ).toLocaleTimeString()})`
                : 'No cached route saved yet.'}
            </Text>
          </View>
        </View>
      )}

      {/* Glowing In-App Reroute Banner */}
      {rerouteBanner && (
        <View style={styles.rerouteBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.rerouteTitle}>REROUTED · ROUTE v{rerouteBanner.route_version}</Text>
            <Text style={styles.rerouteText}>
              Target Shelter: {rerouteBanner.shelter_id ?? 'Updated'} — {rerouteBanner.reroute_reason}
            </Text>
          </View>
          <TouchableOpacity onPress={dismissRerouteBanner}>
            <Feather name="x" size={18} color={COLORS.background} />
          </TouchableOpacity>
        </View>
      )}

      {!displayAssignment && !liveSos ? (
        <View style={styles.emptyCard}>
          <Feather name="compass" size={28} color={COLORS.textSubtle} />
          <Text style={styles.emptyText}>No active SOS route yet. Submit an SOS to receive an evacuation path.</Text>
        </View>
      ) : isNoRoute ? (
        <View style={styles.noRouteCard}>
          <Feather name="alert-octagon" size={28} color={COLORS.danger} />
          <Text style={styles.noRouteTitle}>NO FEASIBLE ROUTE — STAY ALERT, RETRYING AUTOMATICALLY</Text>
          <Text style={styles.noRouteSub}>
            {displayAssignment?.reroute_reason || 'All paths or shelters are currently blocked or at capacity.'}
          </Text>
        </View>
      ) : displayAssignment ? (
        <View style={styles.routeCard}>
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.metaLabel}>ASSIGNED SHELTER</Text>
              <Text style={styles.shelterTitle}>
                {displayAssignment.shelter_id} · {displayShelterName}
              </Text>
            </View>
            <View style={styles.statusPill}>
              <Text style={styles.statusPillText}>{displayAssignment.status.toUpperCase()}</Text>
            </View>
          </View>

          <View style={styles.statsRow}>
            <Text style={styles.statText}>SOS: {displayAssignment.sos_id}</Text>
            <Text style={styles.statText}>Route v{displayAssignment.route_version}</Text>
            <Text style={styles.statText}>Cost: {displayAssignment.total_cost?.toFixed(1) ?? '—'}</Text>
          </View>

          {/* Compact SVG Route Schematic */}
          {displayAssignment.route_path.length >= 2 && (
            <View style={styles.svgWrap}>
              <Svg height="90" width="100%" viewBox="0 0 320 90">
                {displayAssignment.route_path.map((zid, idx) => {
                  const count = displayAssignment.route_path.length;
                  const cx = 30 + (idx * 260) / Math.max(1, count - 1);
                  const nextCx = 30 + ((idx + 1) * 260) / Math.max(1, count - 1);
                  const isLast = idx === count - 1;
                  return (
                    <React.Fragment key={`${zid}-${idx}`}>
                      {!isLast && (
                        <Line x1={cx} y1={42} x2={nextCx} y2={42} stroke={COLORS.primaryLime} strokeWidth={3} />
                      )}
                      <Circle
                        cx={cx}
                        cy={42}
                        r={15}
                        fill={COLORS.backgroundElevated}
                        stroke={isLast ? COLORS.safe : COLORS.primaryLime}
                        strokeWidth={2.5}
                      />
                      <SvgText
                        x={cx}
                        y={46}
                        fill={COLORS.text}
                        fontSize="11"
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        {zid}
                      </SvgText>
                    </React.Fragment>
                  );
                })}
              </Svg>
            </View>
          )}

          {/* Step-by-step Cards */}
          <Text style={styles.metaLabel}>STEP-BY-STEP PATH</Text>
          {displayAssignment.route_path.map((zid, idx) => (
            <View key={`${zid}-step-${idx}`} style={styles.stepCard}>
              <Text style={styles.stepNum}>{idx + 1}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepZone}>Zone {zid}</Text>
                <Text style={styles.stepSub}>
                  {idx === 0
                    ? 'Origin / Evacuation Start'
                    : idx === displayAssignment.route_path.length - 1
                    ? `Destination Shelter (${displayAssignment.shelter_id})`
                    : `Via Road ${displayAssignment.road_ids[idx - 1] ?? ''}`}
                </Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, paddingBottom: 36 },
  title: { color: COLORS.text, fontSize: 22, fontWeight: '800', letterSpacing: 1, marginBottom: 12 },
  staleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.warning,
    backgroundColor: 'rgba(245,158,11,0.14)',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  staleTitle: { color: COLORS.warning, fontWeight: '800', fontSize: 12 },
  staleSub: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },
  rerouteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.primaryLime,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  rerouteTitle: { color: COLORS.background, fontWeight: '900', fontSize: 13 },
  rerouteText: { color: COLORS.background, fontSize: 12, marginTop: 2 },
  emptyCard: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: { color: COLORS.textMuted, textAlign: 'center', fontSize: 13 },
  noRouteCard: {
    backgroundColor: 'rgba(255,42,75,0.14)',
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 10,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  noRouteTitle: { color: COLORS.danger, fontWeight: '900', fontSize: 15, textAlign: 'center' },
  noRouteSub: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center' },
  routeCard: {
    backgroundColor: COLORS.panel,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 14,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  metaLabel: { color: COLORS.textSubtle, fontSize: 10, fontWeight: '700', letterSpacing: 0.8, marginBottom: 4 },
  shelterTitle: { color: COLORS.safe, fontSize: 18, fontWeight: '800' },
  statusPill: { borderWidth: 1, borderColor: COLORS.primaryLime, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  statusPillText: { color: COLORS.primaryLime, fontSize: 11, fontWeight: '800' },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border },
  statText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  svgWrap: { marginVertical: 12, backgroundColor: COLORS.backgroundElevated, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, padding: 6 },
  stepCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.backgroundElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 10,
    marginTop: 6,
  },
  stepNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.panelRaised,
    color: COLORS.primaryLime,
    textAlign: 'center',
    lineHeight: 24,
    fontWeight: '800',
    fontSize: 12,
  },
  stepZone: { color: COLORS.text, fontWeight: '700', fontSize: 14 },
  stepSub: { color: COLORS.textMuted, fontSize: 12 },
});
