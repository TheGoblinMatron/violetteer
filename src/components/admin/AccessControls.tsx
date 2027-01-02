import { useEffect, useState } from 'react';
import { rateLimits } from '../../../shared/limits.ts';
import { useAuth } from '../../context/useAuth.ts';
import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
} from '../../design-system/index.ts';

type Status = { paused: boolean; revision: number; mail: number };
type Account = { id: string; email: string; suspended: boolean; updatedAt: string };
const path = '/api/admin/access';

export default function AccessControls() {
  const { catalogFetch } = useAuth();
  const [status, setStatus] = useState<Status>();
  const [revision, reload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [registration, setRegistration] = useState<Status>();
  const [lookup, setLookup] = useState(false);
  const [email, setEmail] = useState('');
  const [account, setAccount] = useState<Account>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    catalogFetch(path, {}, true)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: Status = await response.json();
        if (active) {
          setStatus((current) => (current && current.revision > data.revision ? current : data));
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [catalogFetch, revision]);

  function post(action: string, body: object) {
    return catalogFetch(path + '/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function inspect(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await post('inspect', { email });
      if (!response.ok) {
        setError(
          response.status === 404 ? 'No eligible account found.' : 'Could not check account. Try again.',
        );
        return;
      }
      setAccount(await response.json());
      setLookup(false);
    } catch {
      setError('Could not check account. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const action = account?.suspended ? 'Restore access' : 'Suspend account';
  const toggle = (registration ?? status)?.paused ? 'Resume registration' : 'Pause registration';
  return (
    <div className="panel mb-24">
      <div className="stack gap-12">
        <h2 className="panel-title">Account access</h2>
        {failed ? (
          <Alert severity="error" action={<Button onClick={() => reload((v) => v + 1)}>Retry</Button>}>
            Could not load access controls.
          </Alert>
        ) : status ? (
          <>
            <p className="body-copy">
              Registration is {status.paused ? 'paused' : 'open'} · {status.mail} of {rateLimits.mail.total}{' '}
              account emails in the last 24 hours
            </p>
            {status.mail >= rateLimits.mail.total * rateLimits.mail.warning && (
              <Alert severity="warning">
                {status.mail >= rateLimits.mail.total
                  ? 'Email limit reached. Verification and reset emails are suppressed. Request them again when capacity returns.'
                  : 'Account email usage is approaching the daily limit.'}
              </Alert>
            )}
            <div className="row wrap gap-8">
              <Button
                variant="outline"
                onClick={() => {
                  setNotice('');
                  setRegistration(status);
                }}
              >
                {toggle}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setNotice('');
                  setEmail('');
                  setError('');
                  setLookup(true);
                }}
              >
                Manage account access
              </Button>
              <Button onClick={() => reload((v) => v + 1)}>Refresh access</Button>
            </div>
          </>
        ) : (
          <p role="status" className="body-copy">
            Loading access controls…
          </p>
        )}
        {notice && (
          <Alert severity="success" role="status">
            {notice}
          </Alert>
        )}
      </div>
      {registration && (
        <ConfirmDialog
          title={toggle + '?'}
          confirmLabel={toggle}
          destructive={!registration.paused}
          errorMessage="Could not change registration. Cancel and refresh access to check the current state."
          onClose={() => setRegistration(undefined)}
          onConfirm={async () => {
            const response = await post('registration', {
              paused: !registration.paused,
              revision: registration.revision,
            });
            if (!response.ok) return false;
            setStatus({ ...registration, paused: !registration.paused, revision: registration.revision + 1 });
            return true;
          }}
        >
          {registration.paused
            ? 'New accounts can be created again.'
            : 'Existing accounts can still sign in, verify their email and reset passwords.'}
        </ConfirmDialog>
      )}
      {lookup && (
        <Dialog open maxWidth="xs" onClose={() => !busy && setLookup(false)} aria-labelledby="access-heading">
          <form onSubmit={inspect}>
            <DialogTitle id="access-heading">Manage account access</DialogTitle>
            <DialogContent>
              <TextField
                fullWidth
                autoFocus
                required
                type="email"
                label="Account email"
                autoComplete="off"
                value={email}
                disabled={busy}
                onChange={(event) => {
                  setError('');
                  setEmail(event.target.value);
                }}
                className="mt-8"
              />
              {error && (
                <Alert severity="error" className="mt-16">
                  {error}
                </Alert>
              )}
            </DialogContent>
            <DialogActions>
              <Button disabled={busy} type="button" onClick={() => setLookup(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                Check account
              </Button>
            </DialogActions>
          </form>
        </Dialog>
      )}
      {account && (
        <ConfirmDialog
          title={action + '?'}
          confirmLabel={action}
          destructive={!account.suspended}
          onClose={() => setAccount(undefined)}
          errorMessage="Could not change access. Cancel and check the account again."
          onConfirm={async () => {
            const response = await post('suspension', { ...account, suspended: !account.suspended });
            if (!response.ok) return false;
            setNotice(
              account.suspended
                ? 'Access restored. A new sign-in is required.'
                : 'Account suspended. Online sessions have been revoked.',
            );
            return true;
          }}
        >
          <strong>{account.email}</strong>
          <p className="body-copy">
            {account.suspended
              ? 'This account can sign in again.'
              : 'End all online sessions and block sign-in. Saved records are preserved. Offline copies may remain available until reconnection.'}
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
