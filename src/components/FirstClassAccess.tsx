import { minutesLabel, rateLimits } from '../../shared/limits.ts';
import { useState } from 'react';
import { Alert, Button, Paper, TextField, Typography } from '../design-system/index.ts';
import { useAuth } from '../context/useAuth.ts';

interface Props {
  claimed: boolean;
  profileBusy: boolean;
  pending: boolean;
  setPending: (pending: boolean) => void;
}

export default function FirstClassAccess({ claimed, profileBusy, pending, setPending }: Props) {
  const { catalogFetch, refreshSession, firstClassClaimsEnabled, fullCatalog, catalogExpiresAt } = useAuth();
  const [alreadyUsed, setAlreadyUsed] = useState(false);
  const [error, setError] = useState('');

  if (fullCatalog && catalogExpiresAt) {
    return (
      <Alert severity="success" sx={{ mb: 3 }}>
        Full catalog access is active until {new Date(catalogExpiresAt).toLocaleString()}.
      </Alert>
    );
  }
  if (!firstClassClaimsEnabled) return null;
  if (claimed || alreadyUsed) {
    return (
      <Alert severity="info" sx={{ mb: 3 }}>
        This account has already used its provisional year of First Class access.
      </Alert>
    );
  }

  async function claim(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileBusy || pending) return;
    const form = event.currentTarget;
    const password = new FormData(form).get('firstClass');
    form.reset();
    setError('');
    setPending(true);
    try {
      const response = await catalogFetch('/api/v1/me/first-class', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (response.status === 201) await refreshSession();
      else if (response.status === 400) setError('Check your First Class update password and try again.');
      else if (response.status === 422) setAlreadyUsed(true);
      else if (response.status === 429)
        setError(
          `Too many attempts. Please try again in ${minutesLabel(rateLimits.firstClassClaims.windowMs)}.`,
        );
      else setError('We couldn’t check your password right now. Please try again later.');
    } catch {
      setError('Couldn’t reach the server. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Paper component="form" onSubmit={claim} sx={{ p: 3, mb: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        First Class access
      </Typography>
      <Typography>
        Enter your First Class update password for one year of full catalog access starting today. Passwords
        expiring up to two years before or after this month qualify.
      </Typography>
      <TextField
        fullWidth
        required
        disabled={pending || profileBusy}
        margin="normal"
        type="password"
        autoComplete="off"
        label="First Class update password"
        name="firstClass"
        helperText={
          profileBusy
            ? 'Save or undo your profile changes before claiming access.'
            : 'Use the update password AVSA sent you.'
        }
      />
      {error && (
        <Alert severity="error" sx={{ my: 1 }}>
          {error}
        </Alert>
      )}
      <Button type="submit" variant="contained" disabled={pending || profileBusy} sx={{ mt: 1 }}>
        {pending ? 'Checking…' : 'Claim my year'}
      </Button>
    </Paper>
  );
}
