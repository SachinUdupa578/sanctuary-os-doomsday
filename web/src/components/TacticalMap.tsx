import React, { useMemo } from 'react';
import type { Assignment, Road, Shelter, SosReport, Zone, ZoneStatus } from '../types/api';

interface TacticalMapProps {
  zones: Zone[];
  roads: Road[];
  shelters: Shelter[];
  assignments: Assignment[];
  sosReports: SosReport[];
  selectedZoneId: string | null;
  onSelectZone?: (zoneId: string) => void;
  showPredictiveOverlay?: boolean;
  compact?: boolean;
}

const STATUS_COLOR: Record<ZoneStatus, string> = {
  safe: '#2EE88A',
  warning: '#F59E0B',
  dangerous: '#FF2A4B',
};

const STATUS_LABEL: Record<ZoneStatus, string> = {
  safe: 'SAFE',
  warning: 'WARN',
  dangerous: 'DANG',
};

export const TacticalMap: React.FC<TacticalMapProps> = ({
  zones,
  roads,
  shelters,
  assignments,
  sosReports,
  selectedZoneId,
  onSelectZone,
  showPredictiveOverlay = false,
  compact = false,
}) => {
  const zoneById = useMemo(() => {
    const map = new Map<string, Zone>();
    zones.forEach((z) => map.set(z.id, z));
    return map;
  }, [zones]);

  const activeRouteRoadIds = useMemo(() => {
    const set = new Set<string>();
    assignments.forEach((a) => {
      if (a.status === 'assigned' || a.status === 'en_route') {
        a.road_ids.forEach((rid) => set.add(rid));
      }
    });
    return set;
  }, [assignments]);

  const unroutableZoneIds = useMemo(() => {
    const set = new Set<string>();
    sosReports.forEach((s) => {
      if (s.status === 'unroutable') {
        set.add(s.zone_id);
      }
    });
    return set;
  }, [sosReports]);

  const shelterByZoneId = useMemo(() => {
    const map = new Map<string, Shelter>();
    shelters.forEach((sh) => map.set(sh.zone_id, sh));
    return map;
  }, [shelters]);

  return (
    <div className="relative w-full overflow-hidden rounded-panel border border-border bg-[#040E0A]">
      <svg
        viewBox="0 0 1000 640"
        className="block h-auto w-full select-none"
        role="img"
        aria-label="SANCTUARY OS Tactical Multiverse Sector Map"
      >
        <defs>
          <radialGradient id="portalGlow" cx="50%" cy="62%" r="45%">
            <stop offset="0%" stopColor="#C7FF00" stopOpacity="0.10" />
            <stop offset="45%" stopColor="#2EE88A" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#040E0A" stopOpacity="0" />
          </radialGradient>
          <pattern id="tacticalGrid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1F4A38" strokeWidth="0.6" strokeOpacity="0.35" />
          </pattern>
          <filter id="glowSoft" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Background Grid & Portal Aura */}
        <rect width="1000" height="640" fill="#040E0A" />
        <rect width="1000" height="640" fill="url(#tacticalGrid)" />
        <rect width="1000" height="640" fill="url(#portalGlow)" />

        {/* Subtle Doomsday Portal Ring around Core Reactor Rift (Z5: 500, 400) */}
        <circle
          cx="500"
          cy="400"
          r="195"
          fill="none"
          stroke="#C7FF00"
          strokeWidth="1"
          strokeOpacity="0.12"
          strokeDasharray="6 8"
        />
        <circle cx="500" cy="400" r="280" fill="none" stroke="#1F4A38" strokeWidth="0.8" strokeOpacity="0.3" />

        {/* Roads (R1-R13) */}
        {roads.map((road) => {
          const from = zoneById.get(road.from_zone_id);
          const to = zoneById.get(road.to_zone_id);
          if (!from || !to) return null;

          const mx = (from.x + to.x) / 2;
          const my = (from.y + to.y) / 2;
          const isRoute = !road.is_blocked && activeRouteRoadIds.has(road.id);

          return (
            <g key={road.id}>
              {/* Base Road Line */}
              <line
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={road.is_blocked ? '#FF2A4B' : isRoute ? '#2EE88A' : '#1F4A38'}
                strokeWidth={road.is_blocked ? 2.5 : isRoute ? 4.5 : 2}
                strokeDasharray={road.is_blocked ? '7 5' : undefined}
                strokeOpacity={road.is_blocked ? 0.85 : isRoute ? 0.95 : 0.75}
                filter={isRoute ? 'url(#glowSoft)' : undefined}
              />

              {/* Animated Evacuation Overlay on Active Route Roads */}
              {isRoute && (
                <line
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke="#C7FF00"
                  strokeWidth={2}
                  className="animate-route-draw"
                  strokeOpacity={0.9}
                />
              )}

              {/* Road Midpoint Badge */}
              <g transform={`translate(${mx}, ${my})`}>
                <rect
                  x={road.is_blocked ? -28 : -22}
                  y={-10}
                  width={road.is_blocked ? 56 : 44}
                  height={20}
                  rx={4}
                  fill="#06140F"
                  stroke={road.is_blocked ? '#FF2A4B' : isRoute ? '#2EE88A' : '#1F4A38'}
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={3.5}
                  textAnchor="middle"
                  fill={road.is_blocked ? '#FF2A4B' : isRoute ? '#C7FF00' : '#A8BFB3'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {road.is_blocked ? `${road.id} ✕` : `${road.id}·${road.distance_units}`}
                </text>
              </g>
            </g>
          );
        })}

        {/* Active Assignment Route Paths (explicitly drawn directional hints) */}
        {assignments
          .filter((a) => (a.status === 'assigned' || a.status === 'en_route') && a.route_path.length >= 2)
          .map((a) => {
            const pts = a.route_path
              .map((zid) => zoneById.get(zid))
              .filter((z): z is Zone => Boolean(z))
              .map((z) => `${z.x},${z.y}`)
              .join(' ');
            if (!pts) return null;
            return (
              <polyline
                key={`route-${a.id}`}
                points={pts}
                fill="none"
                stroke="#C7FF00"
                strokeWidth="2"
                strokeOpacity="0.45"
                strokeDasharray="4 6"
              />
            );
          })}

        {/* Zones (Z1-Z10) */}
        {zones.map((zone) => {
          const color = STATUS_COLOR[zone.effective_status];
          const isSelected = selectedZoneId === zone.id;
          const isUnroutable = unroutableZoneIds.has(zone.id);
          const shelter = shelterByZoneId.get(zone.id);
          const auraRadius = 26 + zone.hazard_intensity * 28;
          const predColor = STATUS_COLOR[zone.predicted_next_status];

          // Keep labels inside 1000x640 bounds (Z7 is at y=620, Z10 at x=920, Z6 at y=540)
          const labelAbove = zone.y > 570;
          const labelYOffset = labelAbove ? -34 : 38;
          const labelXOffset = zone.x > 880 ? -24 : zone.x < 100 ? 24 : 0;

          return (
            <g
              key={zone.id}
              transform={`translate(${zone.x}, ${zone.y})`}
              onClick={() => onSelectZone?.(zone.id)}
              className={onSelectZone ? 'cursor-pointer' : undefined}
              role={onSelectZone ? 'button' : undefined}
              aria-label={`Zone ${zone.id} ${zone.name}, status ${zone.effective_status}`}
            >
              {/* Hazard Intensity Pulse Aura */}
              {(zone.effective_status !== 'safe' || zone.hazard_intensity >= 0.35) && (
                <circle
                  cx={0}
                  cy={0}
                  r={auraRadius}
                  fill={color}
                  fillOpacity={0.14}
                  stroke={color}
                  strokeWidth={1}
                  strokeOpacity={0.35}
                  className="animate-hazard-pulse"
                />
              )}

              {/* Unroutable SOS Alert Ring */}
              {isUnroutable && (
                <circle
                  cx={0}
                  cy={0}
                  r={33}
                  fill="none"
                  stroke="#FF2A4B"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  className="animate-hazard-pulse"
                />
              )}

              {/* Predictive Next Status Outer Ring */}
              {showPredictiveOverlay && (
                <g>
                  <circle
                    cx={0}
                    cy={0}
                    r={27}
                    fill="none"
                    stroke={predColor}
                    strokeWidth={2.5}
                    strokeDasharray="5 3"
                  />
                  <rect x={16} y={-34} width={48} height={16} rx={3} fill="#06140F" stroke={predColor} strokeWidth={1} />
                  <text
                    x={40}
                    y={-22.5}
                    textAnchor="middle"
                    fill={predColor}
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                  >
                    P:{Math.round(zone.p_dangerous * 100)}%
                  </text>
                </g>
              )}

              {/* Selected Target Reticle (inspired by tactical map reference) */}
              {isSelected && (
                <g stroke="#C7FF00" strokeWidth={2} fill="none">
                  <path d="M -30 -18 L -30 -30 L -18 -30" />
                  <path d="M 18 -30 L 30 -30 L 30 -18" />
                  <path d="M -30 18 L -30 30 L -18 30" />
                  <path d="M 18 30 L 30 30 L 30 18" />
                </g>
              )}

              {/* Main Zone Node */}
              <circle
                cx={0}
                cy={0}
                r={20}
                fill="#091C14"
                stroke={color}
                strokeWidth={isSelected ? 3 : 2.2}
                filter={isSelected ? 'url(#glowSoft)' : undefined}
              />

              {/* Zone ID */}
              <text
                x={0}
                y={-1}
                textAnchor="middle"
                fill="#EAF2ED"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
              >
                {zone.id}
              </text>
              {/* Status Short Label inside node so colour is never sole indicator */}
              <text
                x={0}
                y={10}
                textAnchor="middle"
                fill={color}
                fontSize="8"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
              >
                {STATUS_LABEL[zone.effective_status]}
              </text>

              {/* Zone Name Plate */}
              {!compact && (
                <g transform={`translate(${labelXOffset}, ${labelYOffset})`}>
                  <rect
                    x={-58}
                    y={-11}
                    width={116}
                    height={18}
                    rx={4}
                    fill="#06140F"
                    fillOpacity={0.92}
                    stroke="#1F4A38"
                    strokeWidth={0.8}
                  />
                  <text
                    x={0}
                    y={1.5}
                    textAnchor="middle"
                    fill="#EAF2ED"
                    fontSize="10"
                    fontFamily="Barlow, sans-serif"
                    fontWeight="600"
                  >
                    {zone.name}
                  </text>
                </g>
              )}

              {/* Shelter Marker attached to Zone (SH1, SH2, SH3) */}
              {shelter && (
                <g transform={`translate(${zone.x > 750 ? -64 : 28}, -26)`}>
                  <rect
                    x={0}
                    y={0}
                    width={62}
                    height={26}
                    rx={4}
                    fill="#0E241B"
                    stroke={
                      shelter.shelter_status === 'compromised'
                        ? '#FF2A4B'
                        : shelter.shelter_status === 'full'
                        ? '#F59E0B'
                        : '#2EE88A'
                    }
                    strokeWidth={1.2}
                  />
                  <text
                    x={31}
                    y={11}
                    textAnchor="middle"
                    fill="#C7FF00"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                  >
                    {shelter.id} · {shelter.shelter_status.toUpperCase().slice(0, 4)}
                  </text>
                  <text
                    x={31}
                    y={21.5}
                    textAnchor="middle"
                    fill="#A8BFB3"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {shelter.occupancy}/{shelter.capacity}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>

      {/* Map Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-bg-elevated/90 px-3 py-2 text-[11px] font-mono text-text-muted">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-safe" /> SAFE
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-warning" /> WARNING
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-danger" /> DANGEROUS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-lime" /> ACTIVE ROUTE
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-danger" /> BLOCKED ROAD
          </span>
        </div>
        <span className="text-text-subtle">SVG 1000×640 · METRO SECTOR ALPHA</span>
      </div>
    </div>
  );
};
