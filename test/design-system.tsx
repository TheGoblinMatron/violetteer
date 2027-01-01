import { useState } from 'react';
import { DesignProvider } from '../src/design-system/DesignProvider.tsx';
import { Alert, Box, Button, Chip, TextField } from '../src/design-system/index.ts';
import LandingPage from '../src/components/LandingPage.tsx';
import '../src/index.css';

export default function Preview() {
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const [action, setAction] = useState<'login' | 'register'>();
  const next = mode === 'light' ? 'dark' : 'light';
  return (
    <DesignProvider mode={mode}>
      <Box sx={{ p: 2, bgcolor: 'background.inset' }}>
        <Alert severity="info">Violetteer design system · {mode} mode</Alert>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', mt: 2 }}>
          <Button variant="outlined" onClick={() => setMode(next)}>
            Switch to {next} mode
          </Button>
          <Button variant="contained" disabled>
            Disabled
          </Button>
          <Chip label="Bloom color" />
          <TextField size="small" label="Cultivar" />
          <output aria-live="polite">{action && `Selected ${action}`}</output>
        </Box>
      </Box>
      <LandingPage onOpenAuth={setAction} />
    </DesignProvider>
  );
}
