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
  let version = 'old';
  const app = express();
  app.get('/sw.js', (_req, res) => {
    res
      .type('js')
      .set('Cache-Control', 'no-store')
      .send(worker.replace('violetteer-shell-', 'violetteer-shell-' + version + '-'));
  });
  app.get(['/', '/index.html'], (_req, res) => {
    if (version === 'broken') return res.redirect('/login');
    res.type('html').send('<h1>' + version + '</h1><input>');
  });
  app.get('/login', (_req, res) => res.type('html').send('Sign in'));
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
  version = 'broken';
  assert.equal(await update(), 'redundant');
  const fresh = await context.newPage();
  await fresh.goto(origin);
  assert.equal(await fresh.locator('h1').innerText(), 'old');
  version = 'new';
  assert.equal(await update(), 'activated');
  await fresh.reload();
  assert.equal(await fresh.locator('h1').innerText(), 'new');
  assert.equal(await draft.locator('input').inputValue(), 'unfinished');
});
