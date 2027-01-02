import { useNotification } from '../design-system/useNotification.tsx';
import type { Passkey } from '@better-auth/passkey';
import { useAuth } from '../context/useAuth.ts';
import { useState, useEffect } from 'react';
import { Alert, Button, ConfirmDialog } from '../design-system/index.ts';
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
    <div className="panel mb-24">
      <h2 className="panel-title gutter">Passkeys</h2>
      <p className="body-copy">
        Sign in with your fingerprint, face, device PIN or security key. You can still use your password.
      </p>
      {keys === 'error' ? (
        <Alert
          severity="error"
          action={<Button onClick={() => setKeys(null)}>Retry</Button>}
          className="mt-16"
        >
          Couldn’t load passkeys.
        </Alert>
      ) : keys === null ? (
        <div role="status">Loading passkeys…</div>
      ) : (
        <>
          {!keys.length && <p className="body-copy mt-16">No passkeys yet.</p>}
          {keys.map((key) => {
            const name = key.name || 'Passkey';
            const label = key.createdAt
              ? name + ' · Added ' + new Date(key.createdAt).toLocaleString()
              : name;
            return (
              <div key={key.id} className="row center-items wrap gap-8 mt-16">
                <p className="body-copy wrap-text">{label}</p>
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
              </div>
            );
          })}
          {window.PublicKeyCredential ? (
            <Button variant="outline" disabled={busy} onClick={addPasskey} className="mt-16">
              Add a passkey
            </Button>
          ) : (
            <p className="body-copy mt-16">Use a browser that supports passkeys over HTTPS to add one.</p>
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
    </div>
  );
}
