import { useState } from 'react';
import { isAzureSite } from '../lib/session-fetch.ts';
import { Button, Snackbar } from '../design-system/index.ts';
/**
 * AuthContext - React Context for Authentication State
 *
 * This provides authentication state and functions to all components
 * in your app without prop drilling.
 *
 * REACT CONTEXT PATTERN:
 * 1. createContext() creates a "container" for shared state
 * 2. AuthProvider wraps your app and "provides" the state
 * 3. useAuth() hook lets any component access the state
 *
 * WHY USE CONTEXT?
 * Without context, you'd need to pass user data as props through
 * every component: App -> Layout -> Header -> UserMenu
 * With context, UserMenu can directly access auth state.
 */

import { AuthContext, useAuthValue } from './useAuth.ts';

/**
 * AuthProvider - Wraps your app to provide auth state
 *
 * Usage in App.tsx:
 *   <AuthProvider>
 *     <Router>...</Router>
 *   </AuthProvider>
 */
export function AuthProvider({ children }: React.PropsWithChildren) {
  const { limitNotice, clearLimitNotice, checking, isPending, error, revalidate, scope, value } =
    useAuthValue();
  // Better Auth marks a guest session pending again on tab focus. Keep the
  // public form mounted during that refresh, never a signed-in account tree.
  const [guestReady, setGuestReady] = useState(false);
  const guest = !value.isAuthenticated && !error;
  if (!isPending && guestReady !== guest) setGuestReady(guest);
  if (checking || (isPending && !(guestReady && guest))) return <div role="status">Checking session…</div>;
  if (error && isAzureSite(location) && [401, 403].includes(error.status))
    return (
      <main role="alert" style={{ maxWidth: '30rem', margin: '10vh auto', padding: '1.5rem' }}>
        <h1>Reconnect to Violetteer</h1>
        <p>Microsoft couldn’t confirm your access. Sign in again with your invited account.</p>
        <Button variant="contained" href="/.auth/login/aad?post_login_redirect_uri=%2F">
          Sign in with Microsoft
        </Button>
        <Button onClick={revalidate}>Retry</Button>
      </main>
    );
  if (error)
    return (
      <div role="alert">
        Could not check your session. <Button onClick={revalidate}>Retry</Button>
      </div>
    );

  // Isolate all cached pages, autocomplete, detail dialogs, lists and late
  // responses by session and grant. A remount discards the previous state.
  return (
    <AuthContext.Provider key={scope} value={value}>
      {children}
      <Snackbar
        open={!!limitNotice}
        message={limitNotice}
        autoHideDuration={7000}
        onClose={clearLimitNotice}
      />
    </AuthContext.Provider>
  );
}
