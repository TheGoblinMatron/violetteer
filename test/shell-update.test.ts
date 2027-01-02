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
  const pages = new Map([
    ['old', '<h1>old</h1><input>'],
    ['latest', index.replace('<title>Violetteer</title>', '<title>Updated</title>')],
  ]);
  let version = 'old';
  const stamp = (text: string) => text.replace('violetteer-shell-', 'violetteer-shell-' + version + '-');
  const html = () => stamp(pages.get(version) ?? index);
  const integrity = (body: string) => 'sha256-' + createHash('sha256').update(body).digest('base64');
  const app = express();
  app.get('/sw.js', (_req, res) => {
    const script = worker.replace(integrity(index), integrity(html()));
    res.type('js').set('Cache-Control', 'no-store').send(stamp(script));
  });
  app.get(['/', '/index.html'], (_req, res) => {
    if (version === 'portal') return res.type('html').send('Sign in');
    if (version === 'broken') return res.redirect('/login');
    if (version === 'denied') return res.sendStatus(403);
    res.type('html').send(html());
  });
  app.get('/login', (_req, res) => res.type('html').send(version === 'broken' ? 'Sign in' : html()));
  app.get('/assets/{*asset}', (_req, res, next) => {
    if (version === 'mixed') return res.type('js').send('/* wrong release */');
    next();
  });
  let signedIn = false;
  app.get('/api/auth/get-session', (_req, res) =>
    res.json(
      signedIn
        ? {
            user: { id: 'fixture', name: 'Grower', email: 'grower@example.invalid' },
            session: { id: 'synthetic', expiresAt: new Date(Date.now() + 3600000) },
            catalog: { full: false, expiresAt: null },
          }
        : null,
    ),
  );
  app.get('/api/users/me', (_req, res) => res.json({ displayName: 'Grower' }));
  app.get('/api/lists', (_req, res) => res.json([]));
  app.get('/api/user-plants', (_req, res) => res.json([]));
  app.get('/api/auth/passkey/list-user-passkeys', (_req, res) => res.json([]));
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

  // From here the built app must discover updates without a manual worker call.
  const login = await context.newPage();
  login.setDefaultTimeout(8000);
  await login.goto(origin + '/login');
  await login.getByLabel('Email', { exact: true }).waitFor();
  signedIn = true;
  const editor = await context.newPage();
  editor.setDefaultTimeout(8000);
  await editor.setViewportSize({ width: 320, height: 740 });
  await editor.emulateMedia({ colorScheme: 'dark' });
  await editor.goto(origin + '/settings');
  const field = editor.getByLabel('Display Name');
  await field.fill('Keep my draft');
  assert.equal(await editor.getByText(/Update ready/).count(), 0);
  version = 'latest';
  await editor.evaluate(() => window.dispatchEvent(new Event('online')));
  await editor.getByText(/Update ready/).waitFor();
  assert.equal(await field.inputValue(), 'Keep my draft');
  assert.equal(await editor.title(), 'Violetteer');
  assert.equal(await editor.evaluate(() => document.documentElement.scrollWidth), 320);
  await fresh.waitForFunction(() => document.title === 'Updated', undefined, { timeout: 8000 });
  assert.equal(await fresh.getByText(/Update ready/).count(), 0);
  await login.getByText(/Update ready/).waitFor();
  assert.equal(await login.title(), 'Violetteer');
  await login.close();
  await field.fill('Grower');
  const reload = editor.getByRole('button', { name: 'Reload', exact: true });
  await reload.focus();
  await reload.press('Enter');
  await editor.waitForFunction(() => document.title === 'Updated');
  await editor.getByLabel('Display Name').waitFor();
  assert.equal(await editor.getByText(/Update ready/).count(), 0);

  // A normal navigation that starts on the cached release must pick up a rollback too.
  version = 'new';
  await editor.reload();
  await editor.waitForFunction(() => document.title === 'Violetteer');
  await editor.getByLabel('Display Name').waitFor();
  await editor.waitForLoadState('networkidle');
  // WebKit's network emulation disables its service worker. Stop the origin instead.
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await editor.reload();
  assert.equal(await editor.title(), 'Violetteer');
  await editor
    .getByText(/We can’t reach Violetteer|Offline|Waiting for a connection/i)
    .first()
    .waitFor();
  assert.ok((await editor.evaluate(() => caches.keys())).includes('violetteer-thumbnails-v1'));
});
