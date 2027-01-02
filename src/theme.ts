import { createTheme, getContrastRatio, type Theme } from '@mui/material/styles';

declare module '@mui/material/styles' {
  interface Palette {
    heading: string;
    outline: string;
    placeholderIcon: string;
  }
  interface PaletteOptions {
    heading?: string;
    outline?: string;
    placeholderIcon?: string;
  }
  interface TypeBackground {
    inset: string;
    placeholder: string;
  }
}

function createVioletTheme(mode: 'light' | 'dark') {
  const dark = mode === 'dark';
  const primary = dark
    ? { main: '#d9b9ff', dark: '#c9a0f4', contrastText: '#291337' }
    : { main: '#643c89', dark: '#4e2b72', contrastText: '#ffffff' };
  const wash = dark ? '#3d324b' : '#f2edf9';
  const outline = dark ? '#405149' : '#e5e0ea';
  return createTheme({
    palette: {
      mode,
      primary,
      outline,
      divider: outline,
      secondary: dark
        ? { main: '#efbddd', dark: '#e99aca', contrastText: '#36152a' }
        : { main: '#85376b', dark: '#65204e', contrastText: '#ffffff' },
      success: dark
        ? { main: '#a8dfbe', dark: '#83cda2', contrastText: '#10271b' }
        : { main: '#246043', dark: '#18462f', contrastText: '#ffffff' },
      error: dark
        ? { main: '#ffb4ac', dark: '#fa978d', contrastText: '#42120e' }
        : { main: '#ac2832', dark: '#871c27', contrastText: '#ffffff' },
      warning: dark
        ? { main: '#ffd282', dark: '#f2b85c', contrastText: '#372200' }
        : { main: '#854a00', dark: '#6c3b00', contrastText: '#ffffff' },
      info: dark
        ? { main: '#a9d5ff', dark: '#83bfff', contrastText: '#072945' }
        : { main: '#215b88', dark: '#15476e', contrastText: '#ffffff' },
      heading: dark ? '#ebd8ff' : '#46275f',
      text: dark
        ? { primary: '#f1ecf6', secondary: '#c6c0ce' }
        : { primary: '#30293b', secondary: '#62596c' },
      background: dark
        ? { default: '#101513', paper: '#19211e', inset: '#222e29', placeholder: '#293832' }
        : { default: '#ffffff', paper: '#ffffff', inset: '#f8f5fb', placeholder: '#f4f1f6' },
      placeholderIcon: dark ? '#92ad9f' : '#776882',
      action: { hover: dark ? '#ffffff14' : '#643c8910', selected: wash },
    },
    typography: {
      fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      button: { textTransform: 'none', fontWeight: 600, letterSpacing: 'normal' },
      h4: { fontFamily: 'Georgia, serif', fontWeight: 700 },
      h5: { fontFamily: 'Georgia, serif', fontWeight: 700 },
    },
    components: {
      MuiButtonBase: {
        defaultProps: { disableRipple: true },
        styleOverrides: {
          root: {
            '&.Mui-focusVisible': { outline: '2px solid var(--plum)', outlineOffset: 2 },
          },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: 9,
            minHeight: 36,
            // Switch foreground, border and surface together when the mode changes.
            transition: 'none',
            '&[aria-pressed="true"]:enabled': { backgroundColor: wash, borderColor: primary.main },
          },
          sizeLarge: { fontSize: '1rem', padding: '10px 20px', minHeight: 48 },
          // Keep error text bright on dark surfaces, but use a muted fill for destructive actions.
          contained: dark
            ? {
                '&.MuiButton-colorError:enabled': {
                  backgroundColor: '#8c3535',
                  color: '#fff',
                  '&:hover': { backgroundColor: '#a34141' },
                },
              }
            : {},
          outlined: {
            '&.MuiButton-colorPrimary': { borderColor: primary.main, '&:hover': { backgroundColor: wash } },
          },
          text: { '&.MuiButton-colorPrimary:hover': { backgroundColor: wash } },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: { textTransform: 'none', fontWeight: 600, '&.Mui-focusVisible': { outlineOffset: -4 } },
        },
      },
      MuiTabs: { styleOverrides: { indicator: { height: 3 } } },
      MuiOutlinedInput: {
        styleOverrides: { root: { borderRadius: 9 }, notchedOutline: { borderColor: 'var(--stroke)' } },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' }, rounded: { borderRadius: 12 } } },
      MuiCard: { defaultProps: { variant: 'outlined' } },
      MuiDialog: { styleOverrides: { paper: { borderRadius: 16 } } },
      MuiChip: {
        styleOverrides: {
          root: {
            variants: [
              {
                props: { color: 'default', variant: 'filled' },
                style: { backgroundColor: wash, color: 'var(--ink)' },
              },
            ],
          },
          deleteIcon: { color: 'inherit', opacity: 0.7, '&:hover': { opacity: 1 } },
        },
      },
      MuiPagination: {
        defaultProps: { color: 'primary' },
        styleOverrides: { ul: { justifyContent: 'center', margin: '32px 0' } },
      },
    },
  });
}

export const lightTheme = createVioletTheme('light');
export const darkTheme = createVioletTheme('dark');

export const headerPanel = {
  position: {
    anchorOrigin: { vertical: 'bottom', horizontal: 'right' },
    transformOrigin: { vertical: -8, horizontal: 'right' },
  },
  paper: {
    bgcolor: 'background.inset',
    border: '1px solid',
    borderColor: 'divider',
    boxShadow: 8,
  },
} as const;

// CSS layouts and portalled components share the active provider's palette.
export function themeVariables({ palette }: Theme) {
  const dark = palette.mode === 'dark';
  return {
    '--plum': palette.primary.main,
    '--surface': palette.background.paper,
    '--inset': palette.background.inset,
    '--placeholder': palette.background.placeholder,
    '--heading': palette.heading,
    '--ink': palette.text.primary,
    '--muted': palette.text.secondary,
    '--neutral-action': dark ? '#bcc5c0' : palette.text.secondary,
    '--rule': palette.outline,
    '--wash': palette.action.selected,
    '--stroke': dark ? '#8c9f96' : '#90839d',
    '--highlight': dark ? '#61420c' : '#ffe298',
    '--success': palette.success.main,
    '--success-surface': dark ? '#204037' : '#e9f7f0',
    '--error-surface': dark ? '#562927' : '#ffeded',
  };
}

// Blossom colors are data, so their labels must contrast with the swatch
// even when MUI would normally replace the background on keyboard focus.
export function swatchForeground(color: string) {
  // Old list records may contain a name instead of a hex swatch.
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) return 'text.primary';
  return getContrastRatio(color, '#fff') >= 4.5 ? '#fff' : '#000';
}

export function blossomChip(color?: string | null) {
  if (!color) return { bgcolor: 'action.selected', color: 'text.primary' };

  return {
    bgcolor: color,
    color: swatchForeground(color),
    border: color === '#FFFFFF' ? '1px solid' : 'none',
    borderColor: 'grey.400',
    '&.Mui-focusVisible': {
      bgcolor: color,
      outline: '2px solid',
      outlineColor: 'primary.main',
      outlineOffset: 2,
    },
  };
}
