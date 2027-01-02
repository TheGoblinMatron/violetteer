import { rateLimits } from '../../shared/limits.ts';
import { retryDelay } from '../lib/retryDelay.ts';
import { allowLogin, configure, connect, getStatus, restrict, subscribe, sync } from '../offline/sync.ts';
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useSyncExternalStore,
  useState,
  useLayoutEffect,
  useRef,
} from 'react';
import { emailCallback } from '../lib/auth-navigation.ts';
import { useSessionMonitor } from './useSessionMonitor.ts';
import { signIn, signUp, signOut } from '../lib/auth-client.ts';

// Create the context with null as default (will be set by Provider)
export const AuthContext = createContext<ReturnType<typeof useAuthValue>['value'] | null>(null);

export function useAuthValue() {
  const [limitNotice, setLimitNotice] = useState<{ scope: string; message: string }>();
  const offline = useSyncExternalStore(subscribe, getStatus);
  const {
    remote,
    error,
    isPending,
    isRefetching,
    unavailable,
    failure,
    forbidden,
    unauthorized,
    denied,
    timedOut,
    refresh,
    invalidate,
  } = useSessionMonitor(offline.online, offline.signedOut);
  const cached = offline.meta;
  const session =
    offline.signedOut || denied || forbidden || unauthorized
      ? null
      : (remote ??
        (unavailable && cached
          ? {
              user: { id: cached.account, name: 'Collector', email: '', isAdmin: false },
              session: undefined,
              catalog: cached,
            }
          : null));
  const account = session?.user.id;
  const [expired, setExpired] = useState<string | Date | null>(null);
  const grant = session?.catalog?.expiresAt;
  const fullCatalog =
    session?.catalog?.full === true &&
    Boolean(grant) &&
    grant !== expired &&
    (session.session ? true : offline.full);
  const scope = session?.session ? `${session.session.id}/${fullCatalog}` : 'guest';
  const readOnly = !offline.online || !session?.session || unavailable;
  const reader = cached?.account === account && offline.full === fullCatalog ? offline.read : null;
  // A background check must not unmount a verified guest's sign-in form.
  // Only a confirmed guest response can enable this startup exception.
  const [guestReady, setGuestReady] = useState(false);
  if (!isPending && !isRefetching && (!error || forbidden || unauthorized)) {
    const guest = !session && !forbidden;
    if (guestReady !== guest) setGuestReady(guest);
  }
  const loading = !offline.signedOut && (offline.loading || (isPending && !reader && !guestReady));

  useEffect(() => {
    if (!offline.signedOut && !unavailable && !offline.loading && !isRefetching) connect(remote, invalidate);
  }, [remote, unavailable, offline.loading, offline.signedOut, isRefetching, invalidate]);

  useEffect(() => {
    if (!fullCatalog || !grant) return;
    const expiry = new Date(grant).getTime();
    const check = () => {
      if (expiry <= Date.now()) {
        setExpired(grant);
        if (offline.full) restrict();
        if (session?.session) void refresh();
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
  }, [offline.full, fullCatalog, grant, session?.session, refresh]);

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
        if (result.data?.success === true) {
          await refresh();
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
  }, [offline.online, offline.signedOut, refresh]);

  // A connectivity change must not trigger every mounted view to reload
  // and discard its results. Check permission at the point of dispatch.
  const networkScope = useRef<string | null>(null);
  useLayoutEffect(() => {
    networkScope.current = readOnly ? null : scope;
    return () => {
      networkScope.current = null;
    };
  }, [readOnly, scope]);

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
      if (networkScope.current !== scope) return new Response(null, { status: 503 });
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
        await invalidate();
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
    [scope, invalidate, reader, account, fullCatalog],
  );

  // Wrapper functions for signing in/out with better error handling
  const signInWithPasskey = async () => {
    if (offline.signedOut) throw new Error('Reconnect to finish signing out first.');
    const result = await signIn.passkey();
    if (result.error) throw new Error('Passkey sign-in didn’t finish. Try again or use your password.');
  };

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

  // Clear local access immediately even when the server cannot be reached.
  const handleSignOut = async () => configure(null, null, 'logout');

  // The value object that will be available to all consumers
  const value = {
    limitNotice: limitNotice?.scope === scope ? limitNotice.message : '',
    clearLimitNotice: () => setLimitNotice(undefined),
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
    refreshSession: refresh,
    connection: failure && !offline.signedOut ? failure : null,
    retrying: isRefetching,

    // Auth functions
    signIn: handleSignIn,
    signInWithPasskey,
    signUp: handleSignUp,
    signOut: handleSignOut,
  };

  return {
    isPending: loading && !failure,
    blocked:
      !offline.signedOut &&
      !session &&
      (forbidden || (!guestReady && !timedOut && (failure || (error && !unauthorized)))),
    forbidden,
    scope: (session?.session?.id || account) + '/' + fullCatalog + '/' + Boolean(session?.user.isAdmin),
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
