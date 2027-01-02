import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/auth-client.ts';
import { sessionDeadline } from '../lib/catalog-session.ts';
import { sessionCooldown } from '../lib/session-fetch.ts';

type Failure = {
  cause: unknown;
  count: number;
  retryAt: number;
  blockedUntil: number;
};

// Better Auth owns the session and broadcasts authentication changes. Only
// schedule periodic reads in visible tabs. Never share session payloads.
export function useSessionMonitor(online: boolean, signedOut: boolean) {
  const { data, error, isPending, isRefetching, refetch } = useSession();
  const flight = useRef<Promise<void> | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [denied, setDenied] = useState(false);
  const [expired, setExpired] = useState<number>();
  const expiry = sessionDeadline(data ? { session: data.session } : null);

  // A failed probe leaves the previous data in Better Auth. Only a successful
  // response may make it usable again after a denial or a scope mismatch.
  const unauthorized = error?.status === 401;
  const forbidden =
    error && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);
  const transient = Boolean(error && !unauthorized && !forbidden);
  const settled = !isPending && !isRefetching;
  if (forbidden && !denied) setDenied(true);
  if (settled && !error && denied) setDenied(false);
  if (settled && !transient && failure) setFailure(null);

  const refresh = useCallback(() => {
    if (flight.current) return flight.current;
    const request = refetch().finally(() => {
      flight.current = null;
    });
    flight.current = request;
    return request;
  }, [refetch]);

  useEffect(() => {
    if (!transient || signedOut) return;
    const now = Date.now();
    const blockedUntil = sessionCooldown();
    const jitter = 0.8 + Math.random() * 0.4;
    // Coalesce short bursts of network and authentication signals before
    // starting the retry clock. An intervening success cancels this attempt.
    const timer = setTimeout(
      () =>
        setFailure((previous) => {
          const count = (previous?.count ?? 0) + 1;
          const delay = Math.min(60000, 1500 * 2 ** (count - 1) * jitter);
          return { cause: error, count, blockedUntil, retryAt: Math.max(now + delay, blockedUntil) };
        }),
      150,
    );
    return () => clearTimeout(timer);
  }, [error, transient, signedOut]);

  useEffect(() => {
    if (signedOut || !online || !settled || forbidden || (transient && failure?.cause !== error)) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      if (failure) {
        const delay = failure.retryAt - Date.now();
        timer = setTimeout(delay > 2147483647 ? schedule : refresh, Math.max(0, Math.min(2147483647, delay)));
      } else if (data) timer = setTimeout(refresh, 60000);
    };
    const visible = () => {
      if (!document.hidden && !failure) void refresh();
      else schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [online, signedOut, settled, data, failure, forbidden, refresh, transient, error]);

  useEffect(() => {
    if (!Number.isFinite(expiry) || signedOut || expired === expiry) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const remaining = expiry - Date.now();
      if (remaining > 0) timer = setTimeout(check, Math.min(remaining, 2147483647));
      else {
        setExpired(expiry);
        void refresh();
      }
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', check);
    };
  }, [expiry, expired, signedOut, refresh]);

  return {
    remote: denied || unauthorized || expired === expiry ? null : data,
    error,
    isPending,
    isRefetching,
    failure,
    refresh,
    forbidden,
    unauthorized,
    denied,
    timedOut: expired === expiry,
    unavailable: transient || Boolean(failure) || isPending,
    invalidate: useCallback(async () => {
      setDenied(true);
      await refresh();
    }, [refresh]),
  };
}
