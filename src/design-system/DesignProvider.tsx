import type { PropsWithChildren } from 'react';
import GlobalStyles from '@mui/material/GlobalStyles';
import { ThemeProvider } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import { darkTheme, lightTheme, themeVariables } from '../theme.ts';

export function DesignProvider({ children, mode }: PropsWithChildren<{ mode?: 'light' | 'dark' }>) {
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
  const theme = (mode ?? (prefersDark ? 'dark' : 'light')) === 'dark' ? darkTheme : lightTheme;
  return (
    <ThemeProvider theme={theme}>
      <GlobalStyles
        styles={{
          ':root': {
            ...themeVariables(theme),
            colorScheme: theme.palette.mode,
            fontFamily: theme.typography.fontFamily,
            color: theme.palette.text.primary,
            backgroundColor: theme.palette.background.default,
          },
          a: { color: theme.palette.primary.main, fontWeight: 500, textDecoration: 'none' },
          'a:hover': { textDecoration: 'underline' },
          'a.neutral-action, .MuiButton-text.neutral-action:enabled': { color: 'var(--neutral-action)' },
          '.MuiButton-text.neutral-action:enabled:hover': { backgroundColor: theme.palette.action.hover },
          ':focus-visible': { outline: '2px solid var(--plum)', outlineOffset: 2 },
          '@media (prefers-reduced-motion: reduce)': {
            '*, *::before, *::after': {
              transitionDuration: '0s !important',
              animationDuration: '0.01ms !important',
              animationIterationCount: '1 !important',
            },
          },
        }}
      />
      {children}
    </ThemeProvider>
  );
}
