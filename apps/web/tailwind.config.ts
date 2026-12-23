import { THEME_TOKENS } from '@ttb/shared';
import type { Config } from 'tailwindcss';

const { palette, surface, brand, status, radius, spacing, typography, layout } = THEME_TOKENS;

/**
 * §5.6 — the MUI/Tailwind contract.
 * 1. `preflight: false`: Tailwind's reset is what breaks MUI; `<CssBaseline/>` does that job.
 * 2. One token source: every colour below comes from `THEME_TOKENS` in `@ttb/shared`, the
 *    same object `src/theme.ts` maps into `createTheme()`.
 * 3. Tailwind owns layout utilities; MUI owns interactive primitives.
 */
const tokenColors = Object.fromEntries(
  Object.entries(palette).map(([name, color]) => [
    name,
    {
      DEFAULT: color.main,
      tint: color.tint,
      strong: color.strong,
      contrast: color.contrastText,
    },
  ]),
);

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        ...tokenColors,
        brand: {
          DEFAULT: brand.primary,
          dark: brand.primaryDark,
          tint: brand.primaryTint,
          focus: brand.focusRing,
        },
        surface: {
          page: surface.page,
          paper: surface.paper,
          column: surface.column,
          border: surface.border,
          'border-strong': surface.borderStrong,
        },
        ink: {
          DEFAULT: surface.text,
          muted: surface.textMuted,
          subtle: surface.textSubtle,
        },
        state: {
          danger: status.danger,
          'danger-tint': status.dangerTint,
          warning: status.warning,
          'warning-tint': status.warningTint,
          success: status.success,
          'success-tint': status.successTint,
          info: status.info,
          'info-tint': status.infoTint,
        },
      },
      borderRadius: {
        sm: `${radius.sm}px`,
        md: `${radius.md}px`,
        lg: `${radius.lg}px`,
        xl: `${radius.xl}px`,
        pill: `${radius.pill}px`,
      },
      spacing: {
        xs: `${spacing.xs}px`,
        sm: `${spacing.sm}px`,
        md: `${spacing.md}px`,
        lg: `${spacing.lg}px`,
        xl: `${spacing.xl}px`,
        xxl: `${spacing.xxl}px`,
        rail: `${layout.sideRail}px`,
        topbar: `${layout.topBar}px`,
      },
      fontFamily: {
        sans: [typography.fontFamily],
      },
      fontSize: {
        xs: `${typography.size.xs}px`,
        sm: `${typography.size.sm}px`,
        md: `${typography.size.md}px`,
        lg: `${typography.size.lg}px`,
        xl: `${typography.size.xl}px`,
        xxl: `${typography.size.xxl}px`,
      },
      width: {
        column: `${layout.boardColumn}px`,
        drawer: `${layout.drawer}px`,
      },
      minWidth: {
        column: `${layout.boardColumn}px`,
      },
      maxWidth: {
        column: `${layout.boardColumnMax}px`,
      },
      transitionDuration: {
        fast: `${THEME_TOKENS.motion.fast}ms`,
        normal: `${THEME_TOKENS.motion.normal}ms`,
        slow: `${THEME_TOKENS.motion.slow}ms`,
      },
    },
  },
  plugins: [],
};

export default config;
