import { MemoryRouter, useLocation } from 'react-router';
import { useState } from 'react';
import { DesignProvider } from '../src/design-system/DesignProvider.tsx';
import {
  Alert,
  Button,
  Chip,
  ConfirmDialog,
  DateField,
  SearchField,
  SwitchField,
  Avatar,
  TextField,
} from '../src/design-system/index.ts';
import LandingPage from '../src/components/LandingPage.tsx';
import '../src/index.css';

export default function Preview() {
  return (
    <MemoryRouter>
      <Gallery />
    </MemoryRouter>
  );
}

function Gallery() {
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const [date, setDate] = useState('');
  const [confirm, setConfirm] = useState(false);
  const { pathname } = useLocation();
  const next = mode === 'light' ? 'dark' : 'light';
  return (
    <DesignProvider mode={mode}>
      <section className="page-width stack gap-16" style={{ paddingBlock: 24 }}>
        <div className="row wrap gap-16 spread center-items">
          <h1 className="page-title">Violetteer design system</h1>
          <Button variant="outline" onClick={() => setMode(next)}>
            Switch to {next} mode
          </Button>
        </div>
        <div className="row wrap gap-16">
          {['heading', 'ink', 'muted', 'plum', 'wash', 'inset', 'success', 'warning', 'error'].map((role) => (
            <div key={role} className="caption">
              <div
                style={{
                  width: 72,
                  height: 42,
                  borderRadius: 'var(--radius)',
                  background: 'var(--' + role + ')',
                }}
              />
              {role}
            </div>
          ))}
        </div>
        <h2 className="panel-title">Actions and feedback</h2>
        <div className="row wrap gap-16 center-items">
          <Button variant="primary" onClick={() => setConfirm(true)}>
            Review removal
          </Button>
          <Button variant="outline" onClick={() => setDate('')}>
            Clear date
          </Button>
          <Button className="neutral-action" onClick={() => setDate('2025-06-01')}>
            Use sample date
          </Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Chip label="Lavender" />
        </div>
        {confirm && (
          <ConfirmDialog
            title="Remove Winter Lace?"
            confirmLabel="Remove"
            destructive
            onClose={() => setConfirm(false)}
            onConfirm={async () => true}
            errorMessage="Could not remove Winter Lace."
          >
            This is a preview. Your collection will stay unchanged.
          </ConfirmDialog>
        )}
        <Alert severity="success">Collection saved.</Alert>
        <h2 className="panel-title">Fields and choices</h2>
        <div className="row wrap gap-16 center-items">
          <TextField size="small" label="Cultivar" placeholder="Winter Lace" />
          <DateField
            size="small"
            label="Registration date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <SwitchField label="Public collection" description="Other growers can see this collection." />
        </div>
        <div className="row gap-12 center-items">
          <Avatar name="Maya Hall" size="small" />
          <SearchField label="Find a collection" />
        </div>
        <output className="caption muted" aria-live="polite">
          Preview route {pathname}
        </output>
      </section>
      <LandingPage />
    </DesignProvider>
  );
}
