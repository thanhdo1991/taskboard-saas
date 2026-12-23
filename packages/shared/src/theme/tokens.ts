/**
 * THEME_TOKENS — the single token source (§5.6).
 * `apps/web/src/theme.ts` maps these into MUI `createTheme()` and
 * `apps/web/tailwind.config.ts` imports the same object into `theme.extend`.
 * Colour names are the only thing stored in the database and sent over the API (§10.6).
 */

export interface ColorToken {
  /** 500-level base colour. */
  readonly main: string;
  /** 100-level tint, used for chip backgrounds. */
  readonly tint: string;
  /** 700-level strong shade, used for text on the tint (contrast >= 4.5:1). */
  readonly strong: string;
  /** Text colour on top of `main`. */
  readonly contrastText: string;
}

export const THEME_TOKENS = {
  palette: {
    slate: { main: '#64748b', tint: '#f1f5f9', strong: '#334155', contrastText: '#ffffff' },
    red: { main: '#ef4444', tint: '#fee2e2', strong: '#b91c1c', contrastText: '#ffffff' },
    amber: { main: '#f59e0b', tint: '#fef3c7', strong: '#92400e', contrastText: '#1f2937' },
    green: { main: '#22c55e', tint: '#dcfce7', strong: '#15803d', contrastText: '#ffffff' },
    teal: { main: '#14b8a6', tint: '#ccfbf1', strong: '#0f766e', contrastText: '#ffffff' },
    blue: { main: '#3b82f6', tint: '#dbeafe', strong: '#1d4ed8', contrastText: '#ffffff' },
    violet: { main: '#8b5cf6', tint: '#ede9fe', strong: '#6d28d9', contrastText: '#ffffff' },
    pink: { main: '#ec4899', tint: '#fce7f3', strong: '#be185d', contrastText: '#ffffff' },
  },
  surface: {
    page: '#f8fafc',
    paper: '#ffffff',
    column: '#f1f5f9',
    border: '#e2e8f0',
    borderStrong: '#cbd5e1',
    text: '#0f172a',
    textMuted: '#475569',
    textSubtle: '#64748b',
  },
  brand: {
    primary: '#2563eb',
    primaryDark: '#1d4ed8',
    primaryTint: '#dbeafe',
    focusRing: '#1d4ed8',
  },
  status: {
    danger: '#b91c1c',
    dangerTint: '#fee2e2',
    warning: '#92400e',
    warningTint: '#fef3c7',
    success: '#15803d',
    successTint: '#dcfce7',
    info: '#1d4ed8',
    infoTint: '#dbeafe',
  },
  spacing: {
    unit: 4,
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
  },
  radius: {
    sm: 4,
    md: 6,
    lg: 10,
    xl: 14,
    pill: 999,
  },
  typography: {
    fontFamily:
      '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    size: {
      xs: 11,
      sm: 12,
      md: 14,
      lg: 16,
      xl: 20,
      xxl: 24,
    },
    weight: {
      regular: 400,
      medium: 500,
      semibold: 600,
      bold: 700,
    },
    lineHeight: {
      tight: 1.25,
      normal: 1.5,
      relaxed: 1.7,
    },
  },
  layout: {
    sideRail: 248,
    topBar: 56,
    drawer: 480,
    boardColumn: 288,
    boardColumnMax: 340,
  },
  motion: {
    fast: 120,
    normal: 200,
    slow: 320,
  },
} as const;

export type ThemeTokens = typeof THEME_TOKENS;
export type PaletteTokenName = keyof ThemeTokens['palette'];
