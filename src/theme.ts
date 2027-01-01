import { createTheme, getContrastRatio } from '@mui/material/styles';
import { grey, green } from '@mui/material/colors';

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

export const lightTheme = createTheme({
  palette: {
    heading: green[900],
    background: { inset: grey[50], placeholder: grey[100] },
    outline: grey[200],
    placeholderIcon: grey[300],
  },
});

export const darkTheme = createTheme({
  palette: {
    mode: 'dark',
    heading: green[200],
    background: {
      default: '#101513',
      paper: '#19211e',
      inset: '#222e29',
      placeholder: '#293832',
    },
    outline: '#405149',
    placeholderIcon: '#92ad9f',
  },
});

// Blossom colors are data, so their labels must contrast with the swatch
// even when MUI would normally replace the background on keyboard focus.
export function blossomChip(color?: string | null) {
  if (!color) return { bgcolor: 'action.selected', color: 'text.primary' };

  return {
    bgcolor: color,
    color: getContrastRatio(color, '#fff') >= 4.5 ? '#fff' : '#000',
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
