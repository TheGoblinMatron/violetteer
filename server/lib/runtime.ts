import { validateMailSettings } from './azureEmail.ts';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import process from 'node:process';

declare module 'express-serve-static-core' {
  interface Request {
    tester?: string;
  }
}

export function validateRuntime(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV !== 'production') return;
  if (env.AZURE_MAIL_HOST) validateMailSettings(env);
  for (const key of [
    'DATABASE_URL',
    'FRONTEND_URL',
    'BETTER_AUTH_SECRET',
    ...(env.AZURE_MAIL_HOST ? [] : ['RESEND_API_KEY']),
    'AZURE_TENANT_ID',
    'AZURE_CLIENT_ID',
    'AZURE_TESTER_IDS',
    'AZURE_STORAGE_ACCOUNT',
    'IDENTITY_ENDPOINT',
    'IDENTITY_HEADER',
  ]) {
    if (
      !env[key]?.trim() ||
      env[key]?.startsWith('REPLACE_') ||
      env[key]?.startsWith('@Microsoft.KeyVault')
    ) {
      throw new Error(`Missing production setting: ${key}`);
    }
  }
  const origin = new URL(env.FRONTEND_URL!);
  if (
    origin.protocol !== 'https:' ||
    origin.origin !== env.FRONTEND_URL ||
    (env.BETTER_AUTH_URL && env.BETTER_AUTH_URL !== origin.origin)
  ) {
    throw new Error('Use the same HTTPS origin for the frontend and Better Auth');
  }
  if (env.BETTER_AUTH_SECRET!.length < 32) throw new Error('BETTER_AUTH_SECRET is too short');

  const guid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  if (
    ![env.AZURE_TENANT_ID!, env.AZURE_CLIENT_ID!, ...env.AZURE_TESTER_IDS!.split(',')].every((id) =>
      guid.test(id),
    )
  )
    throw new Error('Invalid Entra configuration');
  if (!/^[a-z0-9]{3,24}$/.test(env.AZURE_STORAGE_ACCOUNT!)) throw new Error('Invalid Azure storage account');
  if (new URL(env.DATABASE_URL!).searchParams.get('sslmode') !== 'verify-full')
    throw new Error('Azure requires verified PostgreSQL TLS');
}

validateRuntime(process.env);

// Verify the signed token independently of the App Service sign-in redirect.
export function azureGate(env: NodeJS.ProcessEnv, key?: CryptoKey) {
  const authority = 'https://login.microsoftonline.com/' + env.AZURE_TENANT_ID!.toLowerCase();
  const issuer = authority + '/v2.0';
  const audience = env.AZURE_CLIENT_ID!.toLowerCase();
  const testers = new Set(env.AZURE_TESTER_IDS!.toLowerCase().split(','));
  const getKey = key ? async () => key : createRemoteJWKSet(new URL(authority + '/discovery/v2.0/keys'));
  return async (
    req: { method: string; path: string; get(name: string): string | undefined; tester?: string },
    res: { sendStatus(status: number): unknown; status(code: number): { send(html: string): unknown } },
    next: () => void,
  ) => {
    function deny() {
      // The React recovery screen cannot load when Azure denies the document itself.
      // Keep the denial and never forward query strings, tokens or external return URLs.
      if (
        req.method !== 'GET' ||
        req.get('Sec-Fetch-Dest') !== 'document' ||
        /^\/api(?:\/|$)/i.test(req.path)
      )
        return res.sendStatus(403);
      const target = /^\/(?:collections|settings|list\/\d+|plant\/\d+)?$/.test(req.path) ? req.path : '/';
      return res.status(403).send(`<!doctype html><html lang="en"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Reconnect to Violetteer</title>
        <style>html{color-scheme:light dark;font:1rem/1.5 system-ui}main{max-width:30rem;margin:10vh auto;padding:1.5rem}</style>
        <main><h1>Reconnect to Violetteer</h1>
        <p>Microsoft couldn’t confirm your access. Sign in again with your invited account.</p>
        <a href="/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(target)}">Sign in with Microsoft</a></main></html>`);
    }
    try {
      const token = req.get('X-MS-TOKEN-AAD-ID-TOKEN');
      if (!token) return deny();
      const { payload } = await jwtVerify(token, getKey, {
        algorithms: ['RS256'],
        issuer,
        audience,
        requiredClaims: ['exp', 'sub', 'oid'],
      });
      if (
        !payload.sub ||
        typeof payload.sub !== 'string' ||
        typeof payload.oid !== 'string' ||
        !testers.has(payload.oid.toLowerCase())
      )
        return deny();
      req.tester = payload.sub;
    } catch {
      return deny();
    }
    next();
  };
}
