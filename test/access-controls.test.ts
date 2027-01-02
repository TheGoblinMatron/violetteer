import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { hashPassword } from 'better-auth/crypto';
import { isolatedDatabase } from './isolated-database.ts';
import { reserveMail } from '../server/lib/mailBudget.ts';
import { rateLimits, recordLimits } from '../shared/limits.ts';

test(
  'account protections and storage boundaries',
  { skip: process.env.CATALOG_ROUTE_TESTS !== '1' },
  async (t) => {
    isolatedDatabase(t);
    Object.assign(process.env, {
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: randomUUID(),
      RESEND_API_KEY: 'fixture',
      AZURE_MAIL_HOST: '',
      FRONTEND_URL: 'http://localhost:5173',
      BETTER_AUTH_URL: 'http://localhost:5173',
    });
    const request = globalThis.fetch;
    let delivered = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      delivered++;
      return Response.json({ id: 'test' });
    });
    const { prisma: db } = await import('../server/lib/prisma.ts');
    const { app } = await import('../server/index.ts');
    const server = app.listen(0, '127.0.0.1');
    t.after(async () => {
      server.close();
      server.closeAllConnections();
      await db.$disconnect();
    });
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = 'http://127.0.0.1:' + address.port + '/api/';
    const origin = process.env.FRONTEND_URL!;
    function api(path: string, cookie = '', body?: object, method = body ? 'POST' : 'GET', source = origin) {
      return request(base + path, {
        method,
        headers: { cookie, origin: source, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    const password = randomUUID();
    const hash = await hashPassword(password);
    const email = (id: string) => id + '@example.invalid';
    const login = (id: string) => api('auth/sign-in/email', '', { email: email(id), password });
    async function signIn(id: string) {
      const res = await login(id);
      assert.equal(res.status, 200);
      return res.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; ');
    }
    for (const id of ['admin', 'owner', 'other', 'login']) {
      await db.user.create({
        data: {
          id,
          name: id,
          email: email(id),
          emailVerified: true,
          isAdmin: id === 'admin',
          accounts: { create: { id, accountId: id, providerId: 'credential', password: hash } },
        },
      });
    }
    const admin = await signIn('admin');
    const owner = await signIn('owner');
    const other = await signIn('other');
    const path = 'admin/access';
    await t.test('only the configured frontend receives credentialed access to limit responses', async () => {
      const allowed = await api('auth/sign-in/email', '', undefined, 'OPTIONS');
      assert.equal(allowed.status, 204);
      assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
      const foreign = 'https://other.invalid';
      const response = await api(path, owner, undefined, 'GET', foreign);
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
    });
    await t.test('pause survives stale updates and preserves existing logins', async () => {
      assert.equal((await api(path)).status, 401);
      assert.equal((await api(path, owner)).status, 403);
      await db.user.update({ where: { id: 'admin' }, data: { emailVerified: false } });
      assert.equal((await api(path, admin)).status, 403);
      await db.user.update({ where: { id: 'admin' }, data: { emailVerified: true } });
      const state = await (await api(path, admin)).json();
      assert.deepEqual(state, { paused: false, revision: 0, mail: 0 });
      const pause = { paused: true, revision: 0 };
      assert.equal(
        (await api(path + '/registration', admin, pause, 'POST', 'https://other.invalid')).status,
        403,
      );
      assert.equal((await api(path + '/registration', owner, pause)).status, 403);
      assert.equal((await api(path + '/registration', admin, pause)).status, 200);
      assert.equal((await api(path + '/registration', admin, pause)).status, 412);
      const register = () => api('auth/sign-up/email', '', { email: email('new'), password, name: 'New' });
      const paused = await register();
      assert.equal(paused.status, 503);
      assert.equal(paused.headers.get('access-control-allow-origin'), origin);
      assert.equal(paused.headers.get('access-control-allow-credentials'), 'true');
      assert.equal(delivered, 0);
      assert.equal((await login('owner')).status, 200);
      assert.equal((await api(path + '/registration', admin, { paused: false, revision: 1 })).status, 200);
      assert.equal((await register()).status, 200);
      assert.equal(delivered, 1);
    });
    await t.test(
      'admin-only suspension revokes all sessions, checks target and audits restoration',
      async () => {
        const inspect = (id: string) => api(path + '/inspect', admin, { email: email(id) });
        const change = (data: object) => api(path + '/suspension', admin, data);
        const second = await signIn('other');
        assert.equal((await inspect('admin')).status, 404);
        assert.equal((await inspect('absent')).status, 404);
        const target = await (await inspect('other')).json();
        const suspend = { ...target, suspended: true };
        assert.equal((await change({ ...suspend, id: 'admin' })).status, 400);
        assert.equal((await change({ ...suspend, email: email('owner') })).status, 412);
        assert.equal((await api(path + '/suspension', owner, suspend)).status, 403);
        assert.equal((await change(suspend)).status, 204);
        assert.equal((await change(suspend)).status, 412);
        for (const cookie of [other, second]) assert.equal((await api('users/me', cookie)).status, 401);
        assert.equal((await login('other')).status, 403);
        await assert.rejects(
          db.session.create({
            data: {
              id: randomUUID(),
              token: randomUUID(),
              userId: 'other',
              expiresAt: new Date(Date.now() + 60000),
            },
          }),
          /Account unavailable/,
        );
        assert.equal(await db.session.count({ where: { userId: 'other' } }), 0);
        assert.equal(await db.list.count({ where: { userId: 'other' } }), 1);
        const restore = await (await inspect('other')).json();
        assert.equal(restore.suspended, true);
        assert.equal((await change({ ...restore, suspended: false })).status, 204);
        assert.equal((await api('users/me', other)).status, 401);
        assert.equal((await login('other')).status, 200);
        assert.deepEqual(
          (await db.accessChange.findMany({ orderBy: { id: 'asc' } })).map((row) => [
            row.actorId,
            row.action,
            row.targetId,
          ]),
          [
            ['admin', 'pause', null],
            ['admin', 'resume', null],
            ['admin', 'suspend', 'other'],
            ['admin', 'restore', 'other'],
          ],
        );
      },
    );
    await t.test('only failed credentials count and account keys ignore email case', async () => {
      for (let i = 0; i < 6; i++) assert.equal((await login('login')).status, 200);
      for (let i = 0; i < rateLimits.failedSignIns.account; i++) {
        const result = await api('auth/sign-in/email', '', {
          email: email(i % 2 ? 'LOGIN' : 'login'),
          password: randomUUID(),
        });
        assert.equal(result.status, 401);
      }
      const denied = await login('login');
      assert.equal(denied.status, 429);
      assert.equal(denied.headers.get('access-control-allow-origin'), origin);
      assert.match(denied.headers.get('access-control-expose-headers') ?? '', /\bRetry-After\b/i);
      assert.ok(Number(denied.headers.get('retry-after')) > 0);
      assert.equal((await login('owner')).status, 200);
    });
    await t.test(
      'mail budgets include signup, suppress resends and keep response bodies generic',
      async () => {
        for (const id of ['new', 'new', 'new', 'unknown']) {
          const res = await api('auth/send-verification-email', '', { email: email(id) });
          assert.equal(res.status, 200);
          assert.deepEqual(await res.json(), { status: true });
        }
        assert.equal(delivered, 3);
        const reset = async (id: string) => {
          const r = await api('auth/request-password-reset', '', { email: email(id) });
          assert.equal(r.status, 200);
          return r.json();
        };
        const unknown = await reset('unknown');
        for (let i = 0; i < 4; i++) assert.deepEqual(await reset('owner'), unknown);
        assert.equal(delivered, 6);
        assert.equal(await reserveMail(db, email('OWNER'), 'reset'), false);
        assert.equal(await reserveMail(db, email('owner'), 'verification'), true);
        const attempts = await db.mailAttempt.findMany();
        assert.ok(attempts.every((row) => !row.recipient.includes('@')));
        await db.mailAttempt.createMany({
          data: Array.from({ length: rateLimits.mail.total - attempts.length - 1 }, () => ({
            recipient: 'fixture',
            kind: 'verification',
          })),
        });
        const race = await Promise.all(
          ['one', 'two', 'three'].map((id) => reserveMail(db, email(id), 'reset')),
        );
        assert.equal(race.filter(Boolean).length, 1);
        assert.equal((await (await api(path, admin)).json()).mail, 500);
        assert.deepEqual(await reset('other'), unknown);
        assert.equal(delivered, 6);
        await db.mailAttempt.updateMany({ data: { createdAt: new Date(0) } });
        assert.equal(await reserveMail(db, email('owner'), 'reset'), true);
        assert.equal(await db.mailAttempt.count(), 1);
      },
    );
    await t.test(
      'last slots are atomic, idempotent retries work, grants expand limits, expiry preserves edits',
      async () => {
        const userId = 'owner';
        const { collections, plants, memberships } = recordLimits.free;
        await db.list.createMany({
          data: Array.from({ length: collections - 1 }, (_, i) => ({ userId, name: 'List ' + i })),
        });
        const addList = (name: string) => api('lists', owner, { name });
        const race = await Promise.all([addList('A'), addList('B')]);
        assert.deepEqual(race.map((r) => r.status).sort(), [200, 422]);
        const limited = race.find((r) => r.status === 422)!;
        assert.equal(limited.headers.get('x-record-limit'), 'true');
        assert.match(limited.headers.get('access-control-expose-headers') ?? '', /\bX-Record-Limit\b/i);
        const list = await race.find((r) => r.ok)!.json();
        assert.equal((await api('lists/' + list.id, owner, { name: 'Edited' }, 'PUT')).status, 200);
        await db.userPlant.createMany({ data: Array.from({ length: plants - 1 }, () => ({ userId })) });
        const plant = await db.plant.create({ data: { name: 'Fixture' } });
        const addPlant = () => api('user-plants', owner, { catalogPlantId: plant.id });
        const single = await Promise.all([addPlant(), addPlant()]);
        const created = await single[0].json();
        assert.equal((await single[1].json()).id, created.id);
        assert.equal((await api('user-plants', owner, { customName: 'Too many' })).status, 422);
        const rows = await db.userPlant.findMany({ where: { userId }, select: { id: true } });
        const lists = await db.list.findMany({ where: { userId, id: { not: list.id } }, take: 4 });
        await db.listPlant.createMany({
          data: Array.from({ length: memberships - 1 }, (_, i) => ({
            listId: lists[Math.floor(i / rows.length)].id,
            userPlantId: rows[i % rows.length].id,
          })),
        });
        const link = (id: number) => api('lists/' + list.id + '/user-plants/' + id, owner, {});
        assert.equal((await link(created.id)).status, 200);
        assert.equal((await link(created.id)).status, 200);
        assert.equal((await link(rows.find((row) => row.id !== created.id)!.id)).status, 422);
        const grant = await db.catalogGrant.create({
          data: {
            userId,
            startsAt: new Date(0),
            expiresAt: new Date(Date.now() + 60000),
            source: 'test',
            reason: 'fixture',
            grantedBy: 'fixture',
          },
        });
        assert.equal((await addList('Extra')).status, 200);
        assert.equal((await api('user-plants', owner, { customName: 'Extra' })).status, 200);
        assert.equal((await link(rows.find((row) => row.id !== created.id)!.id)).status, 200);
        await db.catalogGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
        assert.equal((await addList('Overflow')).status, 422);
        assert.equal(
          (await api('user-plants/' + created.id + '/notes', owner, { notes: 'Kept' }, 'PUT')).status,
          200,
        );
        assert.equal(await db.userPlant.count({ where: { userId } }), plants + 1);
      },
    );
    await t.test(
      'concurrent reviews share one last slot across cultivars and preserve ownership',
      async () => {
        const reviewer = await signIn('other');
        const userId = 'other';
        const { free } = rateLimits.reviews;
        await db.user.update({
          where: { id: userId },
          data: { reviewSubmissions: Array(free - 1).fill(new Date()) },
        });
        const plants = await db.plant.createManyAndReturn({
          data: [{ name: 'Review A' }, { name: 'Review B' }],
        });
        const results = await Promise.all(
          plants.map(({ id }) => api('plants/' + id + '/reviews', reviewer, { content: 'A review' })),
        );
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 429]);
        const review = await results.find((r) => r.ok)!.json();
        const endpoint = 'reviews/' + review.id;
        assert.equal((await api(endpoint, owner, { content: 'Changed' }, 'PUT')).status, 404);
        assert.equal((await api(endpoint, owner, undefined, 'DELETE')).status, 404);
        assert.equal(await db.review.count({ where: { userId, content: 'A review' } }), 1);
        assert.equal(
          (await db.user.findUniqueOrThrow({ where: { id: userId } })).reviewSubmissions.length,
          free,
        );
      },
    );
    await t.test('review deletion does not restore daily allowance and edits remain available', async () => {
      const plant = await db.plant.create({ data: { name: 'Review fixture' } });
      const endpoint = 'plants/' + plant.id + '/reviews';
      const submit = () => api(endpoint, owner, { content: 'A review' });
      const first = await (await submit()).json();
      assert.equal((await submit()).status, 422);
      assert.equal((await db.user.findUniqueOrThrow({ where: { id: 'owner' } })).reviewSubmissions.length, 1);
      await db.user.update({
        where: { id: 'owner' },
        data: { reviewSubmissions: Array(10).fill(new Date()) },
      });
      assert.equal((await api('reviews/' + first.id, owner, { content: 'Changed' }, 'PUT')).status, 200);
      assert.equal((await api('reviews/' + first.id, owner, undefined, 'DELETE')).status, 200);
      assert.equal((await submit()).status, 429);
      await db.catalogGrant.updateMany({
        where: { userId: 'owner' },
        data: { revokedAt: null, expiresAt: new Date(Date.now() + 60000) },
      });
      await db.user.update({
        where: { id: 'owner' },
        data: { reviewSubmissions: Array(24).fill(new Date()) },
      });
      const last = await submit();
      assert.equal(last.status, 200);
      assert.equal((await api('reviews/' + (await last.json()).id, owner, undefined, 'DELETE')).status, 200);
      assert.equal((await submit()).status, 429);
      await db.user.update({ where: { id: 'owner' }, data: { reviewSubmissions: [new Date(0)] } });
      assert.equal((await submit()).status, 200);
    });
  },
);
