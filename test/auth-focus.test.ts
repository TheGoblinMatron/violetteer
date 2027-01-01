import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import express from 'express';

// Run after npm run build with the same external Playwright setup as offline-browser.ts.
const engine = process.env.OFFLINE_BROWSER;
test('account forms focus their first field on entry', { skip: !engine }, async (t) => {
  const playwright = createRequire(import.meta.url)('playwright-core');
  const app = express();
  app.get('/api/auth/get-session', (_req, res) => res.json(null));
  app.post('/api/auth/request-password-reset', (_req, res) => res.json({ status: true }));
  app.use(express.static('dist'));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: 'dist' }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const browser = await playwright[engine!].launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    baseURL: 'http://127.0.0.1:' + address.port,
    serviceWorkers: 'block',
    viewport: { width: 390, height: 820 },
    colorScheme: engine === 'chromium' ? 'light' : 'dark',
  });
  page.setDefaultTimeout(5000);
  const focused = (id: string) => page.locator('#' + id + ':focus').waitFor();

  await page.goto('/login');
  await focused('email');
  await page.getByText('Create a free account').click();
  await focused('name');
  await page.keyboard.press('Tab');
  await focused('email');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await focused('email');
  await page.getByText('Forgot password?').click();
  await focused('email');
  await page.keyboard.type('test@example.invalid');
  await page.keyboard.press('Enter');
  await page.getByText('try again').click();
  await focused('email');

  await page.goto('/reset-password');
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('input').count(), 0);
  await page.goto('/reset-password?token=synthetic');
  await focused('password');
  await page.keyboard.type('first-value');
  await page.locator('#confirm').fill('other-value');
  await page.keyboard.press('Enter');
  await page.getByText('Passwords do not match.').waitFor();
  await focused('confirm');
});
