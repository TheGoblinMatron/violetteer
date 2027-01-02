import { useNotification } from '../design-system/useNotification.tsx';
import type { Passkey } from '@better-auth/passkey';
import { useAuth } from '../context/useAuth.ts';
import { useState, useEffect } from 'react';
import { Alert, Box, Button, ConfirmDialog, Paper, Typography } from '../design-system/index.ts';
import { authClient } from '../lib/auth-client.ts';

function addedAt(key: Passkey) {
  return key.createdAt ? new Date(key.createdAt).getTime() : 0;
}

function registrationError(code: unknown) {
  if (code === 'SESSION_NOT_FRESH') return 'Sign out and sign back in before adding a passkey.';
  if (code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED')
    return 'This passkey is already registered. Try a different device or password manager.';
  return 'Passkey setup wasn’t completed. Try again or keep using your password.';
}

export default function PasskeySettings() {
  const { user, refreshSession } = useAuth();
  const account = user?.id;
  // The plugin's shared list cache can outlive a session change. Keep this
  // list inside the session-keyed React tree and discard late responses.
  const [keys, setKeys] = useState<Passkey[] | 'error' | null>(null);
  useEffect(() => {
    if (keys !== null) return;
    let current = true;
    async function load() {
      try {
        const { data, error } = await authClient.passkey.listUserPasskeys();
        if (!current) return;
        if (error) setKeys('error');
        else if (data.some((key) => key.userId !== account)) await refreshSession();
        else setKeys(data.toSorted((a, b) => addedAt(b) - addedAt(a)));
      } catch {
        if (current) setKeys('error');
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [keys, account, refreshSession]);
  const [busy, setBusy] = useState(false);
  const [removal, setRemoval] = useState<{ id: string; label: string } | null>(null);
  const notify = useNotification();

  async function addPasskey() {
    setBusy(true);
    notify(null);
    try {
      const result = await authClient.passkey.addPasskey({ context: account });
      if (result.error) {
        if (result.error.status === 409 || result.error.status === 401) await refreshSession();
        else notify(registrationError('code' in result.error ? result.error.code : undefined), 'error');
      } else {
        setKeys(null);
        notify('Passkey added.');
      }
    } catch {
      notify('Couldn’t reach the server. Check your connection and try again.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Passkeys
      </Typography>
      <Typography>
        Sign in with your fingerprint, face, device PIN or security key. You can still use your password.
      </Typography>
      {keys === 'error' ? (
        <Alert severity="error" sx={{ mt: 2 }} action={<Button onClick={() => setKeys(null)}>Retry</Button>}>
          Couldn’t load passkeys.
        </Alert>
      ) : keys === null ? (
        <div role="status">Loading passkeys…</div>
      ) : (
        <>
          {!keys.length && <Typography sx={{ mt: 2 }}>No passkeys yet.</Typography>}
          {keys.map((key) => {
            const name = key.name || 'Passkey';
            const label = key.createdAt
              ? name + ' · Added ' + new Date(key.createdAt).toLocaleString()
              : name;
            return (
              <Box
                key={key.id}
                sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 2 }}
              >
                <Typography sx={{ overflowWrap: 'anywhere' }}>{label}</Typography>
                <Button
                  disabled={busy}
                  aria-label={`Remove ${label}`}
                  onClick={() => {
                    notify(null);
                    setRemoval({ id: key.id, label });
                  }}
                >
                  Remove
                </Button>
              </Box>
            );
          })}
          {window.PublicKeyCredential ? (
            <Button variant="outlined" sx={{ mt: 2 }} disabled={busy} onClick={addPasskey}>
              Add a passkey
            </Button>
          ) : (
            <Typography sx={{ mt: 2 }}>
              Use a browser that supports passkeys over HTTPS to add one.
            </Typography>
          )}
        </>
      )}
      {removal && (
        <ConfirmDialog
          title="Remove passkey?"
          confirmLabel="Remove passkey"
          destructive
          errorMessage="Couldn’t remove this passkey. Try again."
          onClose={() => setRemoval(null)}
          onConfirm={async () => {
            const { error } = await authClient.passkey.deletePasskey({ id: removal.id });
            if (error) {
              if (error.status === 401 || error.status === 409) await refreshSession();
              return false;
            }
            setKeys(null);
            notify('Passkey removed.');
            return true;
          }}
        >
          Remove <strong>{removal.label}</strong> from this account? You can still sign in with your password.
        </ConfirmDialog>
      )}
    </Paper>
  );
}
