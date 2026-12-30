import { createRemoteJWKSet, jwtVerify } from 'jose';
import process from 'node:process';

export function validateRuntime(env) {
  if (env.NODE_ENV !== 'production') return;
  // The Worker reads private media with its own binding. Only omit the
  // API's write credentials as a pair when uploads are explicitly paused.
  const readOnly = env.DISABLE_UPLOADS === 'true' &&
    !env.R2_ACCESS_KEY_ID && !env.R2_SECRET_ACCESS_KEY;
  for (const key of [
    'DATABASE_URL', 'FRONTEND_URL', 'BETTER_AUTH_SECRET', 'RESEND_API_KEY',
    'CF_ACCESS_ISSUER', 'CF_ACCESS_AUD', 'R2_ACCOUNT_ID', 'R2_BUCKET',
    ...(readOnly ? [] : ['R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']),
  ]) {
    if (!env[key]?.trim() || env[key].startsWith('REPLACE_')) {
      throw new Error(`Missing production setting: ${key}`);
    }
  }
  const origin = new URL(env.FRONTEND_URL);
  if (origin.protocol !== 'https:' || origin.origin !== env.FRONTEND_URL ||
      (env.BETTER_AUTH_URL && env.BETTER_AUTH_URL !== origin.origin)) {
    throw new Error('Use the same HTTPS origin for the frontend and Better Auth');
  }
  if (env.BETTER_AUTH_SECRET.length < 32) throw new Error('BETTER_AUTH_SECRET is too short');
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.CF_ACCESS_ISSUER)) {
    throw new Error('Invalid Cloudflare Access team origin');
  }
  if (!/^[a-f0-9]{32}$/.test(env.R2_ACCOUNT_ID)) throw new Error('Invalid R2 account ID');
  if (!['require', 'verify-full'].includes(new URL(env.DATABASE_URL).searchParams.get('sslmode'))) {
    throw new Error('Production PostgreSQL requires TLS');
  }
}

validateRuntime(process.env);

// The DO hostname is reachable directly. Verify Access at the origin, including
// for routes that the prototype still treats as public. This is a staging gate,
// independent of Better Auth sessions and catalog entitlements.
export function accessGate(issuer, audience, keys = createRemoteJWKSet(
  new URL('/cdn-cgi/access/certs', issuer),
)) {
  return async (req, res, next) => {
    try {
      const { payload } = await jwtVerify(req.get('X-Violetteer-Access'), keys, {
        algorithms: ['RS256'], issuer, audience, requiredClaims: ['exp', 'sub'],
      });
      req.tester = payload.sub;
    } catch {
      return res.sendStatus(403);
    }
    next();
  };
}
