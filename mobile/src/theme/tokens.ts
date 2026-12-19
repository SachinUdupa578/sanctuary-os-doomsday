// Canonical SANCTUARY OS Design Tokens (shared/theme_tokens.json v1.0.2)
export const COLORS = {
  background: '#06140F',
  backgroundElevated: '#091C14',
  panel: '#0E241B',
  panelRaised: '#103B2B',
  border: '#1F4A38',
  text: '#EAF2ED',
  textMuted: '#A8BFB3',
  textSubtle: '#759386',
  primaryLime: '#C7FF00',
  safe: '#2EE88A',
  warning: '#F59E0B',
  danger: '#FF2A4B',
  info: '#38BDF8',
  disabled: '#53665C',
} as const;

export const ZONE_STATUS_META = {
  safe: { label: 'SAFE', color: COLORS.safe, icon: 'check-circle' as const },
  warning: { label: 'WARNING', color: COLORS.warning, icon: 'alert-triangle' as const },
  dangerous: { label: 'DANGEROUS', color: COLORS.danger, icon: 'alert-octagon' as const },
};

export const PRIORITY_META = {
  immediate: { label: 'IMMEDIATE', color: COLORS.danger, icon: 'alert-octagon' as const },
  urgent: { label: 'URGENT', color: COLORS.warning, icon: 'alert-triangle' as const },
  routine: { label: 'ROUTINE', color: COLORS.info, icon: 'info' as const },
};
