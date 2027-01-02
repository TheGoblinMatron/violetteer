import { retryDelay } from './retryDelay.ts';
export function isAzureSite(url: Pick<Location, 'protocol' | 'hostname'>) {
  return url.protocol === 'https:' && url.hostname.endsWith('.azurewebsites.net');
}

let blockedUntil = 0;
export const sessionCooldown = () => blockedUntil;

export async function sessionFetch(input: RequestInfo | URL, init?: RequestInit) {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input), window.location.origin);
  if (
    (init?.method ?? request?.method ?? 'GET').toUpperCase() !== 'GET' ||
    url.origin !== window.location.origin ||
    url.pathname !== '/api/auth/get-session'
  )
    return fetch(input, init);

  // Focus, online and cross-tab signals can also trigger a Better Auth check.
  if (blockedUntil > Date.now())
    return Response.json({ message: 'Please wait before retrying.' }, { status: 429 });
  const caller = init?.signal ?? request?.signal;
  const timeout = AbortSignal.timeout(12000);
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  const read = () => fetch(input, { ...init, signal });
  let response = await read();

  // App Service can keep its cookie after the Entra token expires.
  if ([401, 403].includes(response.status) && isAzureSite(url)) {
    try {
      const refreshed = await fetch('/.auth/refresh', {
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
        signal,
      });
      if (refreshed.ok) response = await read();
    } catch {
      // Keep the denial if Azure requires interactive sign-in.
    }
  }
  if (!signal.aborted && (response.status === 429 || response.status === 503)) {
    const delay = retryDelay(response, 0);
    blockedUntil = delay ? Date.now() + delay : 0;
  }
  // A proxy login page or incomplete JSON is not proof of sign-out.
  // Better Auth expects either null or a session with a usable deadline.
  if (response.ok) {
    const body = await response
      .clone()
      .json()
      .catch(() => undefined);
    if (
      body !== null &&
      (!body?.user?.id || !body.session?.id || !Number.isFinite(Date.parse(body.session.expiresAt)))
    )
      return Response.json({ message: 'Unexpected session response' }, { status: 502 });
  }
  return response;
}
