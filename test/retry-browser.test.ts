import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import express from 'express';
import { retryDelay } from '../src/lib/retryDelay.ts';

test('Retry-After supports seconds, HTTP dates, expiry and missing or malformed values', (t) => {
  const now = Date.UTC(2027, 0, 1);
  t.mock.method(Date, 'now', () => now);
  function delay(header?: string) {
    return retryDelay(new Response(null, { headers: header ? { 'Retry-After': header } : {} }), 60000);
  }
  assert.equal(delay('7'), 7000);
  assert.equal(delay('0'), 0);
  assert.equal(delay(new Date(now + 8000).toUTCString()), 8000);
  assert.equal(delay(new Date(now - 8000).toUTCString()), 0);
  for (const invalid of [undefined, 'bad', '-1', '1.5', '9'.repeat(400)]) assert.equal(delay(invalid), 60000);
});

const engine = process.env.DESIGN_BROWSER;
test('sign-in and collection cooldowns', { skip: !engine }, async (t) => {
  assert.ok(engine && ['chromium', 'webkit', 'firefox'].includes(engine));
  const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch();
  t.after(() => browser.close());
  const app = express();
  let signedIn = false;
  app.get('/api/auth/get-session', (_req, res) =>
    res.json(
      signedIn
        ? {
            session: { id: 'fixture', expiresAt: new Date(Date.now() + 3600000) },
            user: { id: 'fixture', name: 'Collector', email: 'test@example.invalid', emailVerified: true },
            catalog: { full: false, expiresAt: null },
          }
        : null,
    ),
  );
  app.get('/api/lists', (_req, res) => res.json([{ id: 1, name: 'Collection', listPlants: [] }]));
  app.get('/api/{*path}', (_req, res) => res.json([]));
  let attempts = 0;
  app.post(['/api/auth/sign-in/email', '/api/lists'], (_req, res) => {
    attempts++;
    if (attempts === 1) return res.status(429).set('Retry-After', '65').json({ error: 'Too many requests.' });
    if (attempts === 3) return res.status(429).set('Retry-After', '2').json({ message: 'Please wait.' });
    if (signedIn)
      return res.status(422).set('X-Record-Limit', 'true').json({ error: 'Collection limit reached.' });
    res.status(401).json({ message: 'Incorrect credentials.' });
  });
  app.put('/api/lists/1', (_req, res) => res.status(429).json({ error: 'Too many changes.' }));
  app.use(express.static('dist', { dotfiles: 'allow' }));
  app.get(['/login', '/list/new', '/list/1/edit'], (_req, res) =>
    res.sendFile('index.html', { root: 'dist' }),
  );
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const auth of [true, false])
      await t.test((auth ? 'sign in ' : 'create ') + colorScheme, async (t) => {
        signedIn = !auth;
        attempts = 0;
        const width = colorScheme === 'dark' ? 320 : 1100;
        const page = await browser.newPage({
          colorScheme,
          viewport: { width, height: 800 },
          serviceWorkers: 'block',
        });
        t.after(() => page.close());
        page.setDefaultTimeout(5000);
        const now = Date.now();
        await page.clock.setFixedTime(now);
        await page.goto(base + (auth ? '/login' : '/list/new'));
        const first = auth ? page.locator('#email') : page.getByRole('textbox', { name: 'List Name' });
        const second = auth
          ? page.locator('input[name=password]')
          : page.getByLabel('Description (Optional)');
        const firstValue = auth ? 'test@example.invalid' : 'Seedlings';
        const secondValue = auth ? 'synthetic-password' : 'Spring';
        const submit = page.locator('button[type=submit]');
        await first.fill(firstValue);
        await second.fill(secondValue);
        await submit.click();
        const timer = page.getByRole('timer');
        await timer.waitFor();
        assert.equal(await timer.innerText(), '1:05');
        assert.equal(await page.getByRole('alert').count(), 1);
        assert.ok(await submit.isDisabled());
        assert.equal(await first.inputValue(), firstValue);
        assert.equal(await second.inputValue(), secondValue);
        await first.fill(auth ? 'other@example.invalid' : 'New name');
        await first.press('Enter');
        await submit.evaluate((el: HTMLButtonElement) => el.form!.requestSubmit());
        await page.clock.setFixedTime(now + 64000);
        await page.getByText('0:01', { exact: true }).waitFor();
        assert.ok(await submit.isDisabled());
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        const refresh = auth ? page.waitForResponse('**/api/auth/get-session') : undefined;
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        if (refresh) await (await refresh).finished();
        assert.ok(await submit.isDisabled());
        assert.equal(await second.inputValue(), secondValue);
        await page.clock.setFixedTime(now + 66000);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await timer.waitFor({ state: 'hidden' });
        assert.equal(await second.inputValue(), secondValue);
        assert.equal(attempts, 1);
        assert.ok(await submit.isEnabled());
        assert.ok(await first.evaluate((el: HTMLElement) => el === document.activeElement));
        await submit.click();
        await page
          .getByText(auth ? 'Incorrect credentials.' : 'Collection limit reached.', { exact: true })
          .waitFor();
        assert.equal(attempts, 2);
        assert.equal(await page.getByRole('alert').count(), 1);
        assert.equal(await second.inputValue(), secondValue);
        assert.ok(await submit.isEnabled());
        await submit.click();
        await timer.waitFor();
        assert.equal(await timer.innerText(), '0:02');
        assert.equal(await page.getByRole('alert').count(), 1);
        assert.equal(attempts, 3);
        assert.ok(await submit.isDisabled());
        await page.clock.setFixedTime(now + 68000);
        await timer.waitFor({ state: 'hidden' });
        assert.ok(await submit.isEnabled());
        assert.equal(attempts, 3);
      });
  }
  await t.test('list editing falls back to the write window if no header was sent', async (t) => {
    signedIn = true;
    const page = await browser.newPage();
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    await page.goto(base + '/list/1/edit');
    await page.getByRole('textbox', { name: 'List Name' }).fill('Edited');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await page.getByRole('timer').waitFor();
    assert.equal(await page.getByRole('timer').innerText(), '1:00');
    assert.equal(await page.getByRole('alert').count(), 1);
  });
});
