import { isAzureSite } from '../lib/session-fetch.ts';
import { Box, Button, CircularProgress } from '../design-system/index.ts';
import { SessionUnavailable } from '../components/SessionStatus.tsx';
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
  const { isPending, blocked, forbidden, scope, value } = useAuthValue();
  const error = !value.offline.signedOut && value.error;
  if (error && isAzureSite(location) && [401, 403].includes(error.status))
    return (
      <main role="alert" style={{ maxWidth: '30rem', margin: '10vh auto', padding: '1.5rem' }}>
        <h1>Reconnect to Violetteer</h1>
        <p>Microsoft couldn’t confirm your access. Sign in again with your invited account.</p>
        <Button variant="contained" href="/.auth/login/aad?post_login_redirect_uri=%2F">
          Sign in with Microsoft
        </Button>
        <Button onClick={value.refreshSession}>Retry</Button>
      </main>
    );
  if (isPending)
    return (
      <Box role="status" sx={{ minHeight: '80dvh', display: 'grid', placeItems: 'center' }}>
        <CircularProgress aria-label="Checking session" />
      </Box>
    );

  // Isolate all cached pages, autocomplete, detail dialogs, lists and late
  // responses by session and grant. A remount discards the previous state.
  return (
    <AuthContext.Provider key={scope} value={value}>
      {blocked ? <SessionUnavailable forbidden={!!forbidden} /> : children}
    </AuthContext.Provider>
  );
}
