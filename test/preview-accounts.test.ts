import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { hashPassword } from 'better-auth/crypto';
import { isolatedDatabase } from './isolated-database.ts';

test(
  'only preview admins can reset allowlisted empty unverified sign-ups',
  {
    skip: process.env.CATALOG_ROUTE_TESTS !== '1',
  },
  async (t) => {
    const directory = isolatedDatabase(t, { preview: true });
    const fixture = join(directory, 'synthetic.dat');
    const server = createServer().listen(0, '127.0.0.1');
    t.after(() => {
      server.close();
    });
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = 'http://127.0.0.1:' + address.port;
    const email = 'tester+disposable@example.invalid';
    Object.assign(process.env, {
      NODE_ENV: 'test',
      FRONTEND_URL: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomUUID(),
      RESEND_API_KEY: 'synthetic',
      FIRST_CLASS_POWER_FILE: fixture,
      VIOLETTEER_ENV: '',
      PREVIEW_RESET_EMAILS: '',
    });
    const request = globalThis.fetch;
    const mail: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
      mail.push(JSON.parse(String(options.body)).text);
      return Response.json({ id: 'test' });
    });
    const { prisma } = await import('../server/lib/prisma.ts');
    const { app } = await import('../server/index.ts');
    server.on('request', app);
    t.after(() => prisma.$disconnect());

    const password = randomUUID();
    function post(path: string, body: object, cookie = '', source = origin) {
      return request(origin + '/api/' + path, {
        method: 'POST',
        headers: { origin: source, cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    async function login(id: string, isAdmin: boolean) {
      const email = id + '@example.invalid';
      await prisma.user.create({
        data: {
          id,
          email,
          name: id,
          emailVerified: true,
          isAdmin,
          accounts: {
            create: { id, accountId: id, providerId: 'credential', password: await hashPassword(password) },
          },
        },
      });
      const response = await post('auth/sign-in/email', { email, password });
      assert.equal(response.status, 200);
      return response.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
    }
    const admin = await login('admin', true);
    const free = await login('free', false);
    async function enabled(cookie: string) {
      const session = await request(origin + '/api/auth/get-session', { headers: { cookie } });
      return (await session.json()).canResetPreviewAccounts;
    }
    const signup = () => post('auth/sign-up/email', { email, password, name: 'Disposable' });
    assert.ok((await signup()).ok);
    const link = mail.shift()?.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link?.startsWith(origin + '/api/auth/'));
    const target = await prisma.user.findUniqueOrThrow({ where: { email } });
    const userId = target.id;
    const inspect = 'admin/preview-accounts/inspect';
    const reset = 'admin/preview-accounts/reset';
    const remove = (cookie = admin) => post(reset, { email, userId }, cookie);
    assert.equal(await enabled(admin), false);
    process.env.PREVIEW_RESET_EMAILS = email;
    assert.equal((await remove()).status, 404);
    process.env.VIOLETTEER_ENV = 'preview';
    const url = process.env.DATABASE_URL!;
    process.env.DATABASE_URL = url.replace('/violetteer_preview?', '/postgres?');
    assert.equal((await remove()).status, 404);
    process.env.DATABASE_URL = url;
    process.env.PREVIEW_RESET_EMAILS = '*@example.invalid';
    assert.equal((await remove()).status, 404);
    process.env.PREVIEW_RESET_EMAILS = 'other@example.invalid';
    assert.equal((await remove()).status, 422);
    process.env.PREVIEW_RESET_EMAILS += ', ' + email.toUpperCase();
    assert.equal(await enabled(admin), true);
    assert.equal(await enabled(free), false);
    assert.equal((await remove('')).status, 401);
    assert.equal((await remove(free)).status, 403);
    assert.equal((await post(inspect, { email }, free)).status, 403);
    assert.equal((await post(reset, { email, userId }, admin, 'https://other.invalid')).status, 403);
    assert.equal((await post(reset, { email }, admin)).status, 422);
    assert.deepEqual(await (await post(inspect, { email }, admin)).json(), { userId });
    const wishlist = await prisma.list.findUniqueOrThrow({
      where: { userId_name: { userId, name: 'Wishlist' } },
    });
    await prisma.list.update({ where: { id: wishlist.id }, data: { description: null } });
    assert.equal((await remove()).status, 422);
    await prisma.list.update({
      where: { id: wishlist.id },
      data: { description: wishlist.description, updatedAt: wishlist.updatedAt },
    });
    // Every destructive request must recheck state after the inspection.
    for (const flag of ['emailVerified', 'isAdmin', 'isAvsaMember']) {
      await prisma.user.update({ where: { email }, data: { [flag]: true } });
      assert.equal((await remove()).status, 422);
      await prisma.user.update({ where: { email }, data: { [flag]: false } });
    }
    await prisma.user.update({ where: { email }, data: { bio: 'Test profile' } });
    assert.equal((await remove()).status, 422);
    await prisma.user.update({ where: { email }, data: { bio: null } });
    const session = await prisma.session.create({
      data: { id: randomUUID(), token: randomUUID(), expiresAt: new Date(), userId },
    });
    assert.equal((await remove()).status, 422);
    await prisma.session.delete({ where: { id: session.id } });
    const linked = await prisma.account.create({
      data: { id: randomUUID(), providerId: 'other', accountId: randomUUID(), userId },
    });
    assert.equal((await remove()).status, 422);
    await prisma.account.delete({ where: { id: linked.id } });
    const personal = await prisma.userPlant.create({ data: { userId, customNotes: 'Test note' } });
    assert.equal((await remove()).status, 422);
    await prisma.userPlant.delete({ where: { id: personal.id } });
    const review = await prisma.review.create({
      data: {
        user: { connect: { id: userId } },
        plant: { create: { name: 'Test' } },
        content: 'Test review',
      },
    });
    assert.equal((await remove()).status, 422);
    await prisma.review.delete({ where: { id: review.id } });
    const list = await prisma.list.create({ data: { userId, name: 'Private' } });
    assert.equal((await remove()).status, 422);
    await prisma.list.delete({ where: { id: list.id } });
    const grant = await prisma.catalogGrant.create({
      data: {
        userId,
        startsAt: new Date(Date.now() - 60000),
        expiresAt: new Date(),
        source: 'test',
        reason: 'test',
        grantedBy: 'admin',
      },
    });
    assert.equal((await remove()).status, 422);
    await prisma.catalogGrant.delete({ where: { id: grant.id } });
    const recovery = await prisma.verification.create({
      data: {
        id: randomUUID(),
        identifier: 'reset-password:' + randomUUID(),
        value: userId,
        expiresAt: new Date(),
      },
    });
    const resets = await Promise.all([remove(), remove()]);
    assert.deepEqual(resets.map((r) => r.status).sort(), [204, 422]);
    assert.equal(await prisma.verification.count({ where: { id: recovery.id } }), 0);
    assert.equal(await prisma.account.count({ where: { userId } }), 0);
    assert.equal(await prisma.user.count({ where: { email } }), 0);
    assert.ok((await signup()).ok);
    assert.equal((await remove()).status, 422);
    const staleLink = await request(link!, { redirect: 'manual' });
    assert.equal(staleLink.status, 302);
    assert.ok(new URL(staleLink.headers.get('location')!).searchParams.has('error'));
    const replacement = await prisma.user.findUniqueOrThrow({ where: { email } });
    assert.notEqual(replacement.id, userId);
    assert.equal(replacement.emailVerified, false);
    assert.equal(await prisma.user.count(), 3);

    await t.test('verification protects an inspected sign-up before and after redemption', async () => {
      const candidate = await post(inspect, { email }, admin);
      assert.equal(candidate.status, 200);
      const confirmation = { email, ...(await candidate.json()) };
      assert.equal(confirmation.userId, replacement.id);
      mail.shift(); // Lose the initial link. Use the replacement from the resend form.
      assert.ok((await post('auth/send-verification-email', { email })).ok);
      const verify = mail.shift()?.match(/https?:\/\/\S+/)?.[0];
      assert.ok(verify?.startsWith(origin + '/api/auth/'));
      const verified = await request(verify!, { redirect: 'manual' });
      assert.equal(verified.status, 302);
      const cookie = verified.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      assert.ok(cookie);
      const session = async () =>
        (await request(origin + '/api/auth/get-session', { headers: { cookie } })).json();
      assert.equal((await session()).user.emailVerified, true);
      assert.equal((await post(reset, confirmation, admin)).status, 422);
      assert.equal((await post(inspect, { email }, admin)).status, 422);

      const month = new Date().toISOString().slice(2, 7).replace('-', '');
      const current = month + 'eligible'.padEnd(12);
      const claim = (password: string) => post('v1/me/first-class', { password }, cookie);
      writeFileSync(fixture, current + 'truncated');
      assert.equal((await claim('eligible')).status, 503);
      writeFileSync(fixture, '0101' + 'expired'.padEnd(12) + current);
      assert.equal((await claim('expired')).status, 400);
      assert.equal((await session()).catalog.full, false);
      assert.equal(await prisma.catalogGrant.count({ where: { userId: replacement.id } }), 0);
      const granted = await claim(' ELIGIBLE ');
      assert.equal(granted.status, 201);
      const access = await session();
      assert.equal(access.user.id, replacement.id);
      assert.equal(access.user.isAdmin, false);
      assert.equal(access.canResetPreviewAccounts, false);
      assert.equal(access.catalog.full, true);
      assert.equal(access.catalog.expiresAt, (await granted.json()).expiresAt);
      assert.equal((await post(reset, confirmation, admin)).status, 422);
      assert.equal((await session()).catalog.full, true);
      assert.equal(await prisma.catalogGrant.count({ where: { userId: replacement.id } }), 1);
    });

    for (let i = 0; i < 5; i++) {
      const response = await post('auth/send-verification-email', { email: 'unknown@example.invalid' });
      assert.equal(response.status, i === 4 ? 429 : 200);
    }
  },
);
