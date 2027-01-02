import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import express from 'express';

const engine = process.env.OFFLINE_BROWSER;
test('a complete shell upgrade reaches new tabs while a draft stays open', { skip: !engine }, async (t) => {
  assert.ok(engine && ['chromium', 'firefox', 'webkit'].includes(engine));
  const worker = await readFile('dist/sw.js', 'utf8');
  const index = await readFile('dist/index.html', 'utf8');
  const old = '<h1>old</h1><input>';
  const original = 'sha256-' + createHash('sha256').update(index).digest('base64');
  const previous = 'sha256-' + createHash('sha256').update(old).digest('base64');
  let version = 'old';
  const app = express();
  app.get('/sw.js', (_req, res) => {
    const script = version === 'old' ? worker.replace(original, previous) : worker;
    res
      .type('js')
      .set('Cache-Control', 'no-store')
      .send(script.replace('violetteer-shell-', 'violetteer-shell-' + version + '-'));
  });
  app.get(['/', '/index.html'], (_req, res) => {
    if (version === 'portal') return res.type('html').send('Sign in');
    if (version === 'broken') return res.redirect('/login');
    if (version === 'denied') return res.sendStatus(403);
    res.type('html').send(version === 'old' ? old : index);
  });
  app.get('/login', (_req, res) => res.type('html').send('Sign in'));
  app.get('/assets/{*asset}', (_req, res, next) => {
    if (version === 'mixed') return res.type('js').send('/* wrong release */');
    next();
  });
  app.get('/api/auth/get-session', (_req, res) => res.json(null));
  app.use(express.static('dist'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch();
  t.after(() => browser.close());
  const context = await browser.newContext();
  const draft = await context.newPage();
  await draft.goto(origin);
  await draft.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await draft.reload();
  await draft.locator('input').fill('unfinished');
  const update = () =>
    draft.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const before = registration.active;
      await registration.update();
      const next = registration.installing ?? registration.waiting ?? registration.active;
      if (!next || next === before) throw new Error('Missing update');
      return new Promise<string>((resolve) => {
        const check = () => {
          if (next.state === 'activated' || next.state === 'redundant') resolve(next.state);
        };
        next.addEventListener('statechange', check);
        check();
        setTimeout(() => resolve(next.state), 4000);
      });
    });
  const fresh = await context.newPage();
  await draft.evaluate(async () => {
    await caches.open('violetteer-thumbnails-v1');
  });
  for (version of ['broken', 'portal', 'denied', 'mixed']) {
    assert.equal(await update(), 'redundant', version);
    await fresh.goto(origin + '/settings');
    assert.equal(await fresh.locator('h1').innerText(), 'old');
  }
  version = 'new';
  assert.equal(await update(), 'activated');
  await fresh.goto(origin);
  await fresh.getByRole('link', { name: 'Create a free account' }).waitFor({ timeout: 6000 });
  assert.equal(await draft.locator('input').inputValue(), 'unfinished');
  const keys: string[] = await fresh.evaluate(() => caches.keys());
  assert.equal(keys.filter((k) => k.startsWith('violetteer-shell-')).length, 1);
  assert.ok(keys.includes('violetteer-thumbnails-v1'));
});
