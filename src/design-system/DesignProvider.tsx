import type { PropsWithChildren } from 'react';
import { darkTheme, lightTheme, themeVariables } from '../theme.ts';
import { useMediaQuery } from './media.ts';
import './system.css';
export function DesignProvider({ children, mode }: PropsWithChildren<{ mode?: 'light' | 'dark' }>) {
  const dark = useMediaQuery('(prefers-color-scheme: dark)');
  const theme = (mode ?? (dark ? 'dark' : 'light')) === 'dark' ? darkTheme : lightTheme;
  // Root variables also reach overlays portalled outside the application.
  const tokens = Object.entries(themeVariables(theme))
    .map(([name, value]) => name + ':' + value)
    .join(';');
  return (
    <>
      <style>{`:root{color-scheme:${theme.palette.mode};${tokens}}`}</style>
      {children}
    </>
  );
}
