import { createTheme } from '@mui/material/styles';
import { THEME_TOKENS } from '@ttb/shared';

const { surface, brand, status, radius, typography } = THEME_TOKENS;

/**
 * §5.6 — the only place where `THEME_TOKENS` becomes MUI values.
 * `tailwind.config.ts` imports the very same object, so a colour change happens in one file.
 * Dark mode is out of scope for P0 (§5.6 item 5); the structure allows a second palette later.
 */
export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: brand.primary,
      dark: brand.primaryDark,
      light: brand.primaryTint,
      contrastText: '#ffffff',
    },
    error: { main: status.danger, light: status.dangerTint, contrastText: '#ffffff' },
    warning: { main: status.warning, light: status.warningTint, contrastText: '#ffffff' },
    success: { main: status.success, light: status.successTint, contrastText: '#ffffff' },
    info: { main: status.info, light: status.infoTint, contrastText: '#ffffff' },
    background: { default: surface.page, paper: surface.paper },
    text: { primary: surface.text, secondary: surface.textMuted, disabled: surface.textSubtle },
    divider: surface.border,
  },
  shape: { borderRadius: radius.md },
  typography: {
    fontFamily: typography.fontFamily,
    fontSize: typography.size.md,
    h1: { fontSize: typography.size.xxl, fontWeight: typography.weight.bold, lineHeight: typography.lineHeight.tight },
    h2: { fontSize: typography.size.xl, fontWeight: typography.weight.semibold, lineHeight: typography.lineHeight.tight },
    h3: { fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
    h4: { fontSize: typography.size.md, fontWeight: typography.weight.semibold },
    body1: { fontSize: typography.size.md },
    body2: { fontSize: typography.size.sm },
    caption: { fontSize: typography.size.xs },
    button: { textTransform: 'none', fontWeight: typography.weight.semibold },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { textTransform: 'none' } },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: typography.weight.medium },
        label: { fontSize: typography.size.xs },
      },
    },
    MuiTextField: {
      defaultProps: { size: 'small' },
    },
    MuiSelect: {
      defaultProps: { size: 'small' },
    },
    MuiPaper: {
      styleOverrides: { rounded: { borderRadius: radius.lg } },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: radius.xl } },
    },
    MuiTooltip: {
      defaultProps: { arrow: true },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          '&:focus-visible': { outline: `2px solid ${brand.focusRing}`, outlineOffset: '2px' },
        },
      },
    },
  },
});

export default theme;
