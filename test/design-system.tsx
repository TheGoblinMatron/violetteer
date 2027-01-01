import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { getContrastRatio } from '@mui/material/styles';
import { DesignProvider } from '../src/design-system/DesignProvider.tsx';
import { Alert, Box, Button, Chip, TextField } from '../src/design-system/index.ts';
import LandingPage from '../src/components/LandingPage.tsx';
import '../src/index.css';

const root = createRoot(document.getElementById('root')!);
const failures: string[] = [];

function render(mode: 'light' | 'dark') {
  flushSync(() =>
    root.render(
      <DesignProvider mode={mode}>
        <Box sx={{ p: 2, bgcolor: 'background.inset' }}>
          <Alert severity={failures.length ? 'error' : 'success'}>
            {failures.length ? failures.join(' · ') : 'Light and dark button checks passed'}
          </Alert>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', mt: 2 }}>
            <Button variant="outlined" onClick={() => render(mode === 'light' ? 'dark' : 'light')}>
              Switch to {mode === 'light' ? 'dark' : 'light'} mode
            </Button>
            <Button variant="contained" disabled>
              Disabled
            </Button>
            <Chip label="Bloom color" />
            <TextField size="small" label="Cultivar" />
            <output aria-live="polite" />
          </Box>
        </Box>
        <LandingPage
          onOpenAuth={(action) => {
            document.querySelector('output')!.value = action;
          }}
        />
      </DesignProvider>,
    ),
  );
}

// Exercise the real cascade independently of catalog CSS and the machine's color scheme.
for (const mode of ['light', 'dark'] as const) {
  render(mode);
  const page = getComputedStyle(document.documentElement);
  if (page.colorScheme !== mode) failures.push(`Expected ${mode} mode`);
  const actions = document.querySelectorAll<HTMLButtonElement>('.landing-actions button');
  if (actions.length !== 2) failures.push('Missing landing actions');
  for (const action of actions) {
    const style = getComputedStyle(action);
    const background =
      style.backgroundColor === 'rgba(0, 0, 0, 0)' ? page.backgroundColor : style.backgroundColor;
    if (!(getContrastRatio(style.color, background) >= 4.5))
      failures.push(`${mode} ${action.textContent} text`);
    if (
      action.textContent === 'Sign in' &&
      (!parseFloat(style.borderWidth) || getContrastRatio(style.borderColor, page.backgroundColor) < 3)
    )
      failures.push(`${mode} sign-in border`);
    action.click();
    if (document.querySelector('output')!.value !== (action.textContent === 'Sign in' ? 'login' : 'register'))
      failures.push(`${mode} ${action.textContent} action`);
  }
}
render('light');
document.querySelector('output')!.value = '';
if (failures.length) throw new Error(failures.join(', '));
