import { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react';
import { sessionDeadline } from '../lib/catalog-session.ts';
import { useSession, signIn, signUp, signOut } from '../lib/auth-client.ts';

// Create the context with null as default (will be set by Provider)
export const AuthContext = createContext<ReturnType<typeof useAuthValue>['value'] | null>(null);

export function useAuthValue() {
  // useSession is a Better Auth hook that:
  // - Returns current session data if logged in
  // - Returns null if not logged in
  // - Handles loading state while checking
  const { data: session, isPending, error, refetch } = useSession();
  const [checking, setChecking] = useState(false);
  const refreshing = useRef(false);
  const deadline = sessionDeadline(session);
  const fullCatalog = session?.catalog?.full === true;
  const scope = session ? `${session.session.id}/${fullCatalog}` : 'guest';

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

  const catalogFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const response = await fetch(url, {
        ...options,
        credentials: 'include',
        cache: 'no-store',
        headers: { ...options.headers, 'X-Catalog-Scope': scope },
      });
      if (response.status === 401 || response.status === 409) {
        await revalidate();
      }
      return response;
    },
    [scope, revalidate],
  );

  // Wrapper functions for signing in/out with better error handling
  const handleSignIn = async (email: string, password: string) => {
    const result = await signIn.email({
      email,
      password,
    });

    if (result.error) {
      throw new Error(result.error.message || 'Sign in failed');
    }

    return result.data;
  };

  const handleSignUp = async (email: string, password: string, name: string) => {
    const result = await signUp.email({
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
    loading: isPending,

    // Error state
    error,

    // Convenience booleans
    isAuthenticated: !!session?.user,
    isAdmin: !!session?.user?.isAdmin,
    fullCatalog,
    catalogFetch,

    // Auth functions
    signIn: handleSignIn,
    signUp: handleSignUp,
    signOut: handleSignOut,
  };

  return { checking, isPending, error, revalidate, scope, value };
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
