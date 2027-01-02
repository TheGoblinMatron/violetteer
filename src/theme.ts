function createVioletTheme(mode: 'light' | 'dark') {
  const dark = mode === 'dark';
  const primary = dark
    ? { main: '#d9b9ff', dark: '#c9a0f4', contrastText: '#291337' }
    : { main: '#643c89', dark: '#4e2b72', contrastText: '#ffffff' };
  const wash = dark ? '#3d324b' : '#f2edf9';
  const outline = dark ? '#405149' : '#e5e0ea';
  return {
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
  };
}
type Theme = ReturnType<typeof createVioletTheme>;
export const lightTheme = createVioletTheme('light');
export const darkTheme = createVioletTheme('dark');

// CSS layouts and portalled components share the active provider's palette.
export function themeVariables({ palette }: Theme) {
  const dark = palette.mode === 'dark';
  return {
    '--page': palette.background.default,
    '--primary-ink': palette.primary.contrastText,
    '--primary-hover': palette.primary.dark,
    '--secondary': palette.secondary.main,
    '--hover': palette.action.hover,
    '--error': palette.error.main,
    '--error-hover': palette.error.dark,
    '--success-hover': palette.success.dark,
    '--warning': palette.warning.main,
    '--info': palette.info.main,
    '--placeholder-icon': palette.placeholderIcon,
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

// WCAG relative luminance for hex swatches and browser-computed RGB colors.
function luminance(color: string) {
  const hex = color.slice(1);
  const channels = color.startsWith('#')
    ? hex.length === 3
      ? [...hex].map((c) => parseInt(c + c, 16))
      : hex.match(/../g)?.map((c) => parseInt(c, 16))
    : color.match(/[\d.]+/g)?.map(Number);
  if (!channels || channels.length < 3) throw new Error('Expected a hex or RGB color');
  const [r, g, b] = channels.map((channel) => {
    const x = channel / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function getContrastRatio(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function swatchForeground(color: string) {
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) return 'var(--ink)';
  return getContrastRatio(color, '#fff') >= 4.5 ? '#fff' : '#000';
}

export function blossomChip(color?: string | null) {
  return {
    backgroundColor: color || 'var(--wash)',
    color: color ? swatchForeground(color) : 'var(--ink)',
    borderColor: color?.toLowerCase() === '#ffffff' ? 'var(--stroke)' : 'transparent',
  };
}
