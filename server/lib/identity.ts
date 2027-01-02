export const postgresResource = 'https://ossrdbms-aad.database.windows.net';
const tokens = new Map<string, { access_token: string; expires_on: string }>();
export async function identityToken(resource: string, clientId?: string) {
  const key = resource + ':' + (clientId ?? '');
  let token = tokens.get(key);
  if (!token || Number(token.expires_on) < Date.now() / 1000 + 120) {
    const url = new URL(process.env.IDENTITY_ENDPOINT!);
    url.searchParams.set('resource', resource);
    url.searchParams.set('api-version', '2019-08-01');
    if (clientId) url.searchParams.set('client_id', clientId);
    const response = await fetch(url, {
      headers: { 'X-IDENTITY-HEADER': process.env.IDENTITY_HEADER! },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Managed identity unavailable');
    const value = await response.json();
    if (typeof value.access_token !== 'string' || !value.access_token || !Number(value.expires_on))
      throw new Error('Invalid managed identity response');
    token = { access_token: value.access_token, expires_on: value.expires_on };
    tokens.set(key, token);
  }
  return token.access_token;
}
