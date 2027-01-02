import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import express from 'express';
import { createRateLimiters } from '../server/middleware/rateLimits.ts';
import { rateLimits, thumbnailIntervalMs } from '../shared/limits.ts';

test('thumbnail pacing leaves room for other requests', () => {
  assert.equal(thumbnailIntervalMs, 125);
  assert.ok(rateLimits.hosted.windowMs / thumbnailIntervalMs < rateLimits.hosted.limit);
});

test('network, tester and account limits use independent counters', async (t) => {
  const app = express();
  app.set('trust proxy', 1);
  const limits = createRateLimiters(true);
  app.use((req, _res, next) => {
    req.tester = req.get('tester') || 'first';
    req.fullCatalog = req.tester === 'full';
    Object.assign(req, { user: { id: req.tester } });
    next();
  });
  for (const [key, handler] of Object.entries(limits))
    app.get('/' + key, handler, (_req, res) => res.sendStatus(204));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const request = async (key: keyof typeof limits, tester = 'first', ip = '192.0.2.1') => {
    const response = await fetch('http://127.0.0.1:' + address.port + '/' + key, {
      headers: { tester, 'X-Forwarded-For': ip },
    });
    await response.body?.cancel();
    return response;
  };
  for (const key of [
    'verificationEmail',
    'sessionChecks',
    'passkeyLogin',
    'passkeyManagement',
    'auth',
    'firstClassClaims',
    'hosted',
  ] as const) {
    for (let i = 0; i < rateLimits[key].limit; i++) assert.equal((await request(key)).status, 204, key);
    const blocked = await request(key, 'first', '192.0.2.2');
    assert.equal(blocked.status, 429, key);
    assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
    assert.equal((await request(key, 'second')).status, 204);
  }
  for (const key of ['uploadsByIp', 'registrationsByIp'] as const) {
    for (let i = 0; i < rateLimits[key].limit; i++)
      assert.equal((await request(key, 'tester' + i, '192.0.2.1:' + (1000 + i))).status, 204);
    assert.equal((await request(key, 'second')).status, 429);
    assert.equal((await request(key, 'second', '192.0.2.2')).status, 204);
  }
  for (const tier of ['free', 'full'] as const) {
    for (let i = 0; i < rateLimits.uploadAttempts[tier]; i++)
      assert.equal((await request('uploadAttempts', tier)).status, 204);
    assert.equal((await request('uploadAttempts', tier)).status, 429);
  }
});

test('failed sign-ins share a network budget while writes use independent account tiers', async (t) => {
  const { writeLimit } = await import('../server/middleware/rateLimits.ts');
  const app = express();
  const limit = createRateLimiters(false);
  app.use((req, _res, next) => {
    Object.assign(req, {
      user: { id: req.params.id ?? req.get('account') },
      fullCatalog: req.get('account') === 'full',
    });
    next();
  });
  app.post('/sign-in', limit.failedByIp, (_req, res) => res.sendStatus(401));
  app.post('/write', writeLimit, (_req, res) => res.sendStatus(204));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/';
  async function post(path: string, account: string) {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: { account },
    });
    await response.body?.cancel();
    return response.status;
  }
  for (let i = 0; i < rateLimits.failedSignIns.ip; i++) assert.equal(await post('sign-in', 'user' + i), 401);
  assert.equal(await post('sign-in', 'new'), 429);
  for (const tier of ['free', 'full'] as const) {
    for (let i = 0; i < rateLimits.writes[tier]; i++) assert.equal(await post('write', tier), 204);
    assert.equal(await post('write', tier), 429);
  }
});

test('image processing bounds parallel work, rejects overflow and releases slots after failure', async () => {
  const { createImageQueue, ImageQueueFull } = await import('../server/lib/imageQueue.ts');
  const run = createImageQueue({ active: 2, waiting: 2 });
  const started: number[] = [];
  const release: (() => void)[] = [];
  function job(id: number) {
    return run(async () => {
      started.push(id);
      await new Promise<void>((resolve) => {
        release[id] = resolve;
      });
      if (id === 1) throw new Error('invalid image');
    });
  }
  const jobs = [job(0), job(1), job(2), job(3)];
  assert.deepEqual(started, [0, 1]);
  await assert.rejects(job(4), ImageQueueFull);
  release[1]();
  await assert.rejects(jobs[1], /invalid image/);
  assert.deepEqual(started, [0, 1, 2]);
  release[0]();
  await jobs[0];
  assert.deepEqual(started, [0, 1, 2, 3]);
  release[2]();
  release[3]();
  await Promise.all([jobs[2], jobs[3]]);
  assert.equal(await run(async () => 42), 42);
});
