import { useState } from 'react';
import { useAuth } from '../context/useAuth.ts';
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
} from '../design-system/index.ts';

export default function PreviewAccountReset({ onReset }: { onReset: () => void }) {
  const { catalogFetch } = useAuth();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [userId, setUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  function start() {
    setEmail('');
    setError('');
    setUserId('');
    setDone(false);
    setOpen(true);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || done) return;
    const address = email.trim().toLowerCase();
    setBusy(true);
    setError('');
    try {
      const response = await catalogFetch('/api/admin/preview-accounts/' + (userId ? 'reset' : 'inspect'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address, userId: userId || undefined }),
      });
      if (response.status === 422) {
        setUserId('');
        setError('No eligible sign-up found. Check the test address and try again.');
      } else if (response.status !== (userId ? 204 : 200)) {
        setError('Preview reset is unavailable. Check your access and connection.');
      } else if (userId) {
        setDone(true);
        onReset();
      } else {
        const data = await response.json();
        setEmail(address);
        setUserId(data.userId);
      }
    } catch {
      setError('Couldn’t confirm the result. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" onClick={start}>
        Reset test account
      </Button>
      <Dialog open={open} onClose={() => !busy && setOpen(false)} maxWidth="xs" aria-labelledby="reset-title">
        <form onSubmit={submit} aria-busy={busy}>
          <DialogTitle id="reset-title">
            {userId && !done ? 'Delete this test account?' : 'Reset preview sign-up'}
          </DialogTitle>
          <DialogContent>
            <div className="stack wrap-text" style={{ gap: 16 }}>
              {done ? (
                <Alert severity="success" role="status">
                  Test account deleted. You can sign up again. A reset won’t fix an email delivery problem.
                </Alert>
              ) : userId ? (
                <>
                  <p className="body-copy">
                    This permanently deletes the empty, unverified preview account for{' '}
                    <strong>{email}</strong> and its password. This cannot be undone.
                  </p>
                  <FormControlLabel
                    control={<Checkbox autoFocus required disabled={busy} />}
                    label="I’ve checked the test address"
                  />
                </>
              ) : (
                <>
                  <p className="body-copy">
                    Enter an approved test address. Only empty, unverified sign-ups can be reset.
                  </p>
                  <TextField
                    label="Test email"
                    type="email"
                    required
                    autoFocus
                    autoComplete="off"
                    value={email}
                    disabled={busy}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </>
              )}
              {error && <Alert severity="error">{error}</Alert>}
            </div>
          </DialogContent>
          <DialogActions>
            <Button
              className={done ? undefined : 'neutral-action'}
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {done ? 'Close' : 'Cancel'}
            </Button>
            {!done && (
              <Button variant="primary" color={userId ? 'error' : 'primary'} type="submit" disabled={busy}>
                {userId ? 'Delete test account' : 'Check account'}
              </Button>
            )}
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
}
