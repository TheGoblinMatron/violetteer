import { rateLimits } from '../../shared/limits.ts';
import { retryDelay } from '../lib/retryDelay.ts';
import { allowLogin, configure, connect, getStatus, restrict, subscribe, sync } from '../offline/sync.ts';
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useSyncExternalStore,
  useRef,
  useState,
} from 'react';
import { emailCallback } from '../lib/auth-navigation.ts';
import { sessionDeadline } from '../lib/catalog-session.ts';
import { useSession, signIn, signUp, signOut } from '../lib/auth-client.ts';

// Create the context with null as default (will be set by Provider)
export const AuthContext = createContext<ReturnType<typeof useAuthValue>['value'] | null>(null);

export function useAuthValue() {
  // useSession is a Better Auth hook that:
  // - Returns current session data if logged in
  // - Returns null if not logged in
  // - Handles loading state while checking
  const { data: remote, isPending, error, refetch } = useSession();
  const [limitNotice, setLimitNotice] = useState<{ scope: string; message: string }>();
  const [checking, setChecking] = useState(false);
  const refreshing = useRef(false);
  const offline = useSyncExternalStore(subscribe, getStatus);
  const unavailable = isPending || (error && ![401, 403].includes(error.status));
  const cached = offline.meta;
  const session =
    offline.signedOut || (!unavailable && error)
      ? null
      : unavailable && cached
        ? {
            user: { id: cached.account, name: 'Collector', email: '', isAdmin: false },
            session: undefined,
            catalog: cached,
          }
        : remote;
  const account = session?.user.id;
  const deadline = session?.session ? sessionDeadline(remote) : Infinity;
  const [expired, setExpired] = useState<string | Date | null>(null);
  const grant = session?.catalog?.expiresAt;
  const fullCatalog =
    session?.catalog?.full === true &&
    Boolean(grant) &&
    grant !== expired &&
    (session.session ? true : offline.full);
  const scope = session?.session ? `${session.session.id}/${fullCatalog}` : 'guest';
  const readOnly = !offline.online || !session?.session || Boolean(error);
  const reader = cached?.account === account && offline.full === fullCatalog ? offline.read : null;
  const loading = !offline.signedOut && (offline.loading || (isPending && !reader));

  // Drop the old tree while revalidating an expired or mismatched session.
  const revalidate = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    setChecking(true);
    try {
      await refetch();
    } finally {
      refreshing.current = false;
      setChecking(false);
    }
  }, [refetch]);

  // Polling and Better Auth's focus refresh handle early revocations and new
  // grants. Clear an open page at the known deadline even without interaction.
  useEffect(() => {
    const delay = deadline - Date.now();
    if (!Number.isFinite(delay)) return;
    const timer = setTimeout(revalidate, Math.min(2147483647, Math.max(0, delay) + 10));
    return () => clearTimeout(timer);
  }, [deadline, revalidate]);

  useEffect(() => {
    if (!offline.signedOut && !unavailable && !offline.loading) connect(error ? null : remote, revalidate);
  }, [remote, error, unavailable, offline.loading, offline.signedOut, revalidate]);

  useEffect(() => {
    if (!fullCatalog || !grant) return;
    const expiry = new Date(grant).getTime();
    const check = () => {
      if (expiry <= Date.now()) {
        setExpired(grant);
        if (offline.full) restrict();
      }
    };
    const timer = setInterval(check, 30000);
    const exact = setTimeout(check, Math.max(0, Math.min(2147483647, expiry - Date.now())));
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      clearTimeout(exact);
      window.removeEventListener('focus', check);
    };
  }, [offline.full, fullCatalog, grant]);

  useEffect(() => {
    window.addEventListener('online', revalidate);
    return () => window.removeEventListener('online', revalidate);
  }, [revalidate]);

  useEffect(() => {
    if (!offline.signedOut) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let delay = 1500;
    // Connectivity events are hints. A captive portal or temporarily
    // unreachable API must not silently resurrect the old session.
    async function finishLogout() {
      try {
        const result = await signOut();
        if (!result.error) {
          await refetch();
          if (!cancelled) allowLogin();
          return;
        }
      } catch {
        // Keep the local logout marker until the server acknowledges it.
      }
      if (!cancelled) {
        retry = setTimeout(finishLogout, delay);
        delay = Math.min(60000, delay * 2);
      }
    }
    finishLogout();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [offline.online, offline.signedOut, refetch]);

  const catalogFetch = useCallback(
    async (
      url: string,
      { inlineLimits, ...options }: RequestInit & { inlineLimits?: boolean } = {},
      networkOnly = false,
    ) => {
      const write = options.method && options.method !== 'GET';
      if (!write && reader && !networkOnly) {
        // An action may still hold the callback from before a write or sign-out.
        const latest = getStatus();
        if (latest.meta?.account !== account || latest.full !== fullCatalog || !latest.read)
          return new Response(null, { status: 409 });
        const local = latest.read(url);
        if (local) return local;
      }
      if (readOnly) return new Response(null, { status: 503 });
      const response = await fetch(url, {
        ...options,
        credentials: 'include',
        cache: 'no-store',
        headers: { ...options.headers, 'X-Catalog-Scope': scope },
      });
      // A rejected name correction leaves the session and the editor draft valid.
      const scopeConflict =
        response.status === 409 && response.headers.get('X-Catalog-Conflict') !== 'review';
      if (response.status === 401 || scopeConflict) {
        await revalidate();
      }
      if (write && !inlineLimits && (response.headers.has('X-Record-Limit') || response.status === 429)) {
        const body = await response
          .clone()
          .json()
          .catch(() => null);
        if (typeof body?.error === 'string') setLimitNotice({ scope, message: body.error });
      }
      if (write && response.ok) await sync(true);
      return response;
    },
    [scope, revalidate, reader, readOnly, account, fullCatalog],
  );

  // Wrapper functions for signing in/out with better error handling
  const handleSignIn = async (email: string, password: string) => {
    if (offline.signedOut) throw new Error('Reconnect to finish signing out first.');
    let retryMs: number = rateLimits.failedSignIns.windowMs;
    const result = await signIn.email({
      email,
      password,
      fetchOptions: {
        onError({ response }) {
          if (response.status === 429) retryMs = retryDelay(response, retryMs);
        },
      },
    });

    if (result.error) {
      if (result.error.status === 429) return { retryMs };
      if (result.error.code === 'EMAIL_NOT_VERIFIED') return 'unverified' as const;
      throw new Error(result.error.message || 'Sign in failed');
    }

    return 'signed-in' as const;
  };

  const handleSignUp = async (email: string, password: string, name: string) => {
    const result = await signUp.email({
      callbackURL: emailCallback('email-verified', window.location),
      email,
      password,
      name,
    });

    if (result.error) {
      throw new Error(result.error.message || 'Sign up failed');
    }

    return result.data;
  };

  const handleSignOut = async () => {
    if (offline.preference) {
      await configure(null, null, 'logout');
      return;
    }
    setChecking(true);
    try {
      await signOut();
      await refetch();
    } finally {
      setChecking(false);
    }
  };

  // The value object that will be available to all consumers
  const value = {
    // User data (null if not logged in)
    user: session?.user ?? null,

    // Loading state (true while checking session)
    loading,
    offline,
    readOnly,
    usingSnapshot: Boolean(reader),

    // Error state
    error,

    // Convenience booleans
    isAuthenticated: !!session?.user,
    isAdmin: !readOnly && !!session?.user?.isAdmin,
    fullCatalog,
    catalogFetch,
    catalogExpiresAt: grant,
    canResetPreviewAccounts: !readOnly && remote?.canResetPreviewAccounts === true,
    firstClassClaimsEnabled: !readOnly && remote?.firstClassClaimsEnabled === true,
    refreshSession: revalidate,

    // Auth functions
    signIn: handleSignIn,
    signUp: handleSignUp,
    signOut: handleSignOut,
  };

  return {
    limitNotice: limitNotice?.scope === scope ? limitNotice.message : '',
    clearLimitNotice: () => setLimitNotice(undefined),
    checking: checking && !reader,
    isPending: loading,
    error: !reader && !offline.signedOut && error,
    revalidate,
    scope: (session?.session?.id || account) + '/' + fullCatalog,
    value,
  };
}

/**
 * useAuth - Custom hook to access auth context
 *
 * Usage in any component:
 *   const { user, isAuthenticated, signIn, signOut } = useAuth();
 *
 * Throws an error if used outside of AuthProvider (helps catch bugs)
 */
export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }

  return context;
}
