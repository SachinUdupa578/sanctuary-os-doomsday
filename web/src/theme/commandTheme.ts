export const commandTheme = {
  bgPrimary: '#030f0c', bgSurface: '#051712', accentPrimary: '#f0cc5c', accentSecondary: '#d9a738',
  dangerColor: '#ef4444', safeColor: '#34d399', warningColor: '#f59e0b',
  textPrimary: '#e6f4ee', textMuted: '#91aa9e',
} as const;
export type CommandTheme = typeof commandTheme;
