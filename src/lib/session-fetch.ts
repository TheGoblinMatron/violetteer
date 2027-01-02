export function isAzureSite(url: Pick<Location, 'protocol' | 'hostname'>) {
  return url.protocol === 'https:' && url.hostname.endsWith('.azurewebsites.net');
}

// App Service can keep its session cookie after the Entra token expires.
// Only retry the read-only session probe, never a mutation or an unrelated 403.
export async function sessionFetch(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, init);
  if (response.status !== 403 && response.status !== 401) return response;
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input), window.location.origin);
  if (
    (init?.method ?? request?.method ?? 'GET').toUpperCase() !== 'GET' ||
    url.origin !== window.location.origin ||
    !isAzureSite(url) ||
    url.pathname !== '/api/auth/get-session'
  )
    return response;
  try {
    const refreshed = await fetch('/.auth/refresh', {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: init?.signal ?? request?.signal,
    });
    if (refreshed.ok) return fetch(input, init);
  } catch {
    // Keep the original denial if Azure requires interactive sign-in.
  }
  return response;
}
