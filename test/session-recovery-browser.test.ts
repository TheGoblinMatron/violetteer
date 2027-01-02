import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import express from 'express';

const engine = process.env.DESIGN_BROWSER;
test('session recovery', { skip: !engine }, async (t) => {
  assert.ok(engine && ['chromium', 'firefox', 'webkit'].includes(engine));
  const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch();
  t.after(() => browser.close());
  const app = express();
  const session = {
    user: { id: 'fixture', name: 'Grower', email: 'grower@example.invalid', isAdmin: true },
    session: { id: 'synthetic', expiresAt: new Date(Date.now() + 3600000) },
    catalog: { full: false, expiresAt: null },
  };
  let status = 200;
  let guest = false;
  let attempts = 0;
  let writes = 0;
  app.get('/api/auth/get-session', (_req, res) => {
    attempts++;
    if (status === 200 && guest) return res.json(null);
    if (status === 429) res.set('Retry-After', '2');
    res.status(status).json(status === 200 ? session : { message: 'Unavailable' });
  });
  let acknowledgeLogout = false;
  app.post('/api/auth/sign-out', (_req, res) => {
    if (acknowledgeLogout) guest = true;
    res.json({ success: acknowledgeLogout });
  });
  app.get('/api/auth/passkey/list-user-passkeys', (_req, res) => res.json([]));
  app.get('/api/users/me', (_req, res) => res.json({ displayName: 'Grower' }));
  app.put('/api/users/me', (_req, res) => {
    writes++;
    res.sendStatus(500);
  });
  app.get('/api/lists', (_req, res) => res.json([{ id: 2, name: 'Garden', listPlants: [] }]));
  app.get('/api/user-plants', (_req, res) => res.json([]));
  app.use(express.static('dist', { dotfiles: 'allow' }));
  app.get(['/settings', '/list/2/edit', '/login'], (_req, res) =>
    res.sendFile('index.html', { root: 'dist', dotfiles: 'allow' }),
  );
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const context = await browser.newContext({
    colorScheme: engine === 'chromium' ? 'light' : 'dark',
    viewport: { width: 360, height: 800 },
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const probe = async () => {
    const response = page.waitForResponse(origin + '/api/auth/get-session');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await response;
  };
  const retry = page.getByRole('button', { name: 'Retry now' });
  const profile = page.getByLabel('Display Name');
  const save = page.getByRole('button', { name: 'Save Changes' });
  const warning = page.getByText(/Connection interrupted/);
  await t.test('startup retries without granting access or navigating away', async () => {
    status = 503;
    await page.goto(origin + '/settings?source=test#account');
    await page.getByText('We can’t reach Violetteer').waitFor();
    assert.equal(await profile.count(), 0);
    status = 200;
    await profile.waitFor();
    assert.equal(page.url(), origin + '/settings?source=test#account');
  });
  await t.test('429 keeps a profile draft, respects cooldown, and recovers automatically', async () => {
    await profile.fill('Private draft');
    status = 429;
    await probe();
    await warning.waitFor();
    assert.ok(await retry.isDisabled());
    assert.ok(await save.isDisabled());
    assert.equal(await profile.inputValue(), 'Private draft');
    const before = attempts;
    await page.evaluate(() => {
      for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('visibilitychange'));
    });
    status = 200;
    await page.getByText('Connection restored.').waitFor();
    assert.equal(attempts, before + 1);
    assert.ok(await save.isEnabled());
    assert.equal(await profile.inputValue(), 'Private draft');
    assert.equal(writes, 0);
  });
  await t.test('repeated failures keep the collection editor and allow manual retry', async () => {
    await page.goto(origin + '/list/2/edit');
    const field = page.getByLabel(/List Name/);
    await field.fill('Draft collection');
    status = 502;
    await probe();
    await warning.waitFor();
    assert.equal(await field.inputValue(), 'Draft collection');
    assert.ok(await field.isDisabled());
    status = 200;
    await retry.click();
    await page.getByText('Connection restored.').waitFor();
    assert.equal(await field.inputValue(), 'Draft collection');
    assert.ok(await field.isEnabled());
  });
  await t.test('confirmed denials clear private content', async () => {
    status = 403;
    await probe();
    await page.getByText('Access denied', { exact: true }).waitFor();
    assert.equal(await page.getByLabel(/List Name/).count(), 0);
    status = 401;
    await retry.click();
    await page.locator('#email').waitFor();
    assert.ok(page.url().includes('returnTo=%2Flist%2F2%2Fedit'));
  });

  await t.test(
    'offline preserves a draft and revoked admin privileges stay removed after reconnect',
    async () => {
      status = 200;
      await page.goto(origin + '/settings');
      await profile.fill('Offline draft');
      await page.context().setOffline(true);
      await page.locator('fieldset:disabled').first().waitFor();
      assert.equal(await profile.inputValue(), 'Offline draft');
      assert.ok(await save.isDisabled());
      session.user.isAdmin = false;
      const response = page.waitForResponse(origin + '/api/auth/get-session');
      await page.context().setOffline(false);
      await response;
      await page.getByRole('button', { name: 'Account menu' }).click();
      await page.getByRole('menu').waitFor();
      assert.equal(await page.getByText('Admin Dashboard').count(), 0);
      await page.keyboard.press('Escape');
    },
  );
  await t.test('an outage cannot extend the lifetime of an open session', async () => {
    session.session.expiresAt = new Date(Date.now() + 1800);
    await page.goto(origin + '/settings');
    await profile.waitFor();
    status = 503;
    await page.locator('#email').waitFor();
    assert.ok(page.url().includes('returnTo=%2Fsettings'));
    assert.equal(await profile.count(), 0);
  });
  await t.test('a background outage keeps a guest sign-in draft in memory', async () => {
    guest = true;
    status = 200;
    await page.goto(origin + '/login');
    const email = page.locator('#email');
    await email.fill('guest@example.invalid');
    status = 503;
    await probe();
    await warning.waitFor();
    assert.equal(await email.inputValue(), 'guest@example.invalid');
    status = 200;
    await retry.click();
    await page.getByText('Connection restored.').waitFor();
    assert.equal(await email.inputValue(), 'guest@example.invalid');
    guest = false;
  });
  await t.test('HTTP success alone cannot clear a pending logout', async () => {
    session.session.expiresAt = new Date(Date.now() + 3600000);
    await page.goto(origin + '/settings');
    await profile.waitFor();
    const logout = page.waitForResponse(origin + '/api/auth/sign-out');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Sign Out' }).click();
    await logout;
    await page.getByRole('link', { name: 'Create a free account' }).waitFor();
    const nextAttempt = page.waitForResponse(origin + '/api/auth/sign-out');
    await nextAttempt;
    assert.equal(await page.evaluate(() => localStorage.getItem('violetteer:logout')), 'pending');
    assert.equal(await profile.count(), 0);
    acknowledgeLogout = true;
    await page.waitForFunction(() => !localStorage.getItem('violetteer:logout'));
    guest = false;
  });
  await t.test('a hidden tab stops polling and coalesces simultaneous resume signals', async () => {
    session.session.expiresAt = new Date(Date.now() + 3600000);
    status = 200;
    await page.goto('about:blank');
    const tab = await page.context().newPage();
    await tab.clock.install();
    await tab.goto(origin + '/settings');
    await tab.getByLabel('Display Name').waitFor();
    await tab.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const before = attempts;
    await tab.clock.fastForward(180000);
    assert.equal(attempts, before);
    const response = tab.waitForResponse(origin + '/api/auth/get-session');
    await tab.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('visibilitychange'));
    });
    await response;
    assert.equal(attempts, before + 1);
    await tab.close();
  });
});
