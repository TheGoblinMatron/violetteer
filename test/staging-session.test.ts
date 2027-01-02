import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sessionFetch } from '../src/lib/session-fetch.ts';
import { issueStagingGrant } from '../server/lib/staging-grant.ts';
import { isolatedDatabase } from './isolated-database.ts';

test('refresh Azure once only for forbidden same-origin session reads', async (t) => {
  const origin = 'https://demo.azurewebsites.net';
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin } } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });
  const calls: string[] = [];
  let refresh = 200;
  let denial = 403;
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    calls.push(input);
    return new Response(null, { status: input === '/.auth/refresh' ? refresh : denial });
  });
  const url = origin + '/api/auth/get-session';
  assert.equal((await sessionFetch(url)).status, 403);
  assert.deepEqual(calls.splice(0), [url, '/.auth/refresh', url]);
  denial = 401;
  await sessionFetch(url);
  assert.deepEqual(calls.splice(0), [url, '/.auth/refresh', url]);
  denial = 403;
  refresh = 403;
  await sessionFetch(url);
  assert.deepEqual(calls.splice(0), [url, '/.auth/refresh']);
  await sessionFetch(url, { method: 'POST' });
  await sessionFetch(origin + '/api/users/me');
  await sessionFetch('https://other.azurewebsites.net/api/auth/get-session');
  assert.equal(calls.length, 3);
});

test(
  'only verified staging invitees get a single revocable grant',
  { skip: process.env.CATALOG_ROUTE_TESTS !== '1' },
  async (t) => {
    isolatedDatabase(t);
    const { prisma } = await import('../server/lib/prisma.ts');
    t.after(async () => prisma.$disconnect());
    const email = 'fixture@example.invalid';
    const env = {
      DEPLOY_ENV: 'staging',
      STAGING_CATALOG_GRANTOR: 'fixture',
      STAGING_CATALOG_HASHES: createHash('sha256').update(email).digest('hex'),
    };
    const { id } = await prisma.user.create({ data: { id: 'fixture', email } });
    const grant = () => issueStagingGrant(prisma, id, env);
    await grant();
    await prisma.user.update({ where: { id }, data: { emailVerified: true } });
    await issueStagingGrant(prisma, id, { ...env, DEPLOY_ENV: 'production' });
    await issueStagingGrant(prisma, id, { ...env, STAGING_CATALOG_HASHES: 'other' });
    assert.equal(await prisma.catalogGrant.count(), 0);
    await Promise.all([grant(), grant()]);
    assert.equal(await prisma.catalogGrant.count(), 1);
    await prisma.catalogGrant.updateMany({ data: { revokedAt: new Date() } });
    await grant();
    assert.equal(await prisma.catalogGrant.count({ where: { revokedAt: null } }), 0);
  },
);

test('invalid session payloads are temporary failures and only probes observe the cooldown', async (t) => {
  const origin = 'https://fixture.invalid';
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin } } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });
  const url = origin + '/api/auth/get-session';
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let count = 0;
  let result = new Response('<html>Sign in to Wi-Fi</html>');
  t.mock.method(globalThis, 'fetch', async () => {
    count++;
    return result.clone();
  });
  assert.equal((await sessionFetch(url)).status, 502);
  result = Response.json({ user: { id: 'fixture' }, session: { id: 'incomplete' } });
  assert.equal((await sessionFetch(url)).status, 502);
  result = new Response('null');
  assert.equal((await sessionFetch(url)).status, 200);
  result = new Response(null, { status: 503, headers: { 'Retry-After': '20' } });
  assert.equal((await sessionFetch(url)).status, 503);
  result = Response.json(null);
  assert.equal((await sessionFetch(url)).status, 429);
  assert.equal(count, 4);
  await sessionFetch(origin + '/api/auth/sign-out', { method: 'POST' });
  assert.equal(count, 5);
  now += 20000;
  assert.equal((await sessionFetch(url)).status, 200);
  assert.equal(count, 6);
});
