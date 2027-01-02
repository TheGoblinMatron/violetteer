import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';
import { hashPassword } from 'better-auth/crypto';
import express from 'express';
import { isolatedDatabase } from './isolated-database.ts';

test('optional passkeys', { skip: process.env.CATALOG_ROUTE_TESTS !== '1' }, async (t) => {
  isolatedDatabase(t);
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  // WebAuthn requires a domain as the relying party ID.
  const origin = `http://localhost:${address.port}`;
  Object.assign(process.env, {
    BETTER_AUTH_SECRET: randomUUID(),
    BETTER_AUTH_URL: origin,
    FRONTEND_URL: origin,
    RESEND_API_KEY: '',
    // Better Auth skips origin checks in test mode. Exercise the local server policy.
    NODE_ENV: 'development',
    AZURE_MAIL_HOST: '',
  });
  const { prisma: db } = await import('../server/lib/prisma.ts');
  const { app } = await import('../server/index.ts');
  server.on('request', app);
  t.after(async () => {
    await db.$disconnect();
  });
  const base = origin + '/api';
  const password = randomUUID();
  const hash = await hashPassword(password);
  const cookies: Record<string, string> = {};
  for (const id of ['free', 'paid']) {
    const email = `${id}@example.invalid`;
    await db.user.create({
      data: {
        id,
        email,
        name: id,
        emailVerified: true,
        accounts: { create: { id, accountId: id, providerId: 'credential', password: hash } },
      },
    });
    const response = await fetch(base + '/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', origin: process.env.FRONTEND_URL! },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 200);
    cookies[id] = response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
  }
  const path = '/auth/passkey/';
  const get = async <T>(actor: string | null, endpoint: string) => {
    const response = await fetch(base + endpoint, { headers: { cookie: cookies[actor ?? ''] || '' } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    return response.json() as Promise<T>;
  };
  await t.test('passkeys require device verification and belong to one account', async () => {
    assert.equal((await fetch(base + path + 'generate-register-options')).status, 401);
    const staleTab = await fetch(base + path + 'generate-register-options?context=paid', {
      headers: { cookie: cookies.free },
    });
    assert.equal(staleTab.status, 409);
    const options = await get<{
      rp: { id: string };
      authenticatorSelection: { userVerification: string; residentKey: string };
    }>('free', path + 'generate-register-options');
    assert.equal(options.rp.id, 'localhost');
    assert.equal(options.authenticatorSelection.userVerification, 'required');
    assert.equal(options.authenticatorSelection.residentKey, 'required');
    const login = await get<{ userVerification: string }>(null, path + 'generate-authenticate-options');
    assert.equal(login.userVerification, 'required');
    const key = await db.passkey.create({
      data: {
        id: randomUUID(),
        userId: 'free',
        credentialID: 'fixture',
        publicKey: 'fixture',
        deviceType: 'singleDevice',
        counter: 0,
        backedUp: false,
      },
    });
    const list = path + 'list-user-passkeys';
    assert.deepEqual(await get('paid', list), []);
    const remove = async (actor: string, requestOrigin = origin) =>
      (
        await fetch(base + path + 'delete-passkey', {
          method: 'POST',
          headers: { origin: requestOrigin, cookie: cookies[actor], 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: key.id }),
        })
      ).status;
    assert.equal(await remove('paid'), 401);
    assert.equal((await fetch(base + list)).status, 401);
    assert.equal(await remove('free', 'https://other.invalid'), 403);
    assert.equal((await get<{ id: string }[]>('free', list))[0].id, key.id);
    assert.equal(await remove('free'), 200);
    assert.deepEqual(await get('free', list), []);
  });

  await t.test(
    'registration requires a recent session even when password sign-in is still valid',
    async () => {
      await db.session.updateMany({
        where: { userId: 'free' },
        data: { createdAt: new Date(Date.now() - 2 * 86400000) },
      });
      const response = await fetch(base + path + 'generate-register-options', {
        headers: { cookie: cookies.free },
      });
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, 'SESSION_NOT_FRESH');
      assert.deepEqual(await get('free', path + 'list-user-passkeys'), []);
    },
  );

  if (process.env.OFFLINE_BROWSER !== 'chromium') return;
  await t.test('passkey enrollment, sign-in, removal and password fallback', async (t) => {
    app.use(express.static('dist', { dotfiles: 'allow' }));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: 'dist', dotfiles: 'allow' }));
    const { chromium } = createRequire(import.meta.url)('playwright-core');
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const ctx = await browser.newContext({ viewport: { width: 390, height: 820 }, colorScheme: 'light' });
    const login = async (actor: string) => {
      const response = await ctx.request.post(base + '/auth/sign-in/email', {
        headers: { origin },
        data: { email: actor + '@example.invalid', password },
      });
      assert.equal(response.status(), 200);
    };
    await login('paid');
    const account = await ctx.newPage();
    account.setDefaultTimeout(6000);
    async function attachDevice(page: typeof account) {
      const device = await ctx.newCDPSession(page);
      await device.send('WebAuthn.enable');
      await device.send('WebAuthn.addVirtualAuthenticator', {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
    }
    await attachDevice(account);
    await account.route(
      '**/passkey/list-user-passkeys',
      (route: { fulfill: (response: object) => Promise<void> }) =>
        route.fulfill({ status: 503, json: { message: 'Unavailable' } }),
      { times: 1 },
    );
    await account.goto(origin + '/settings');
    await account.getByText(/Couldn’t load passkeys/).waitFor();
    await account.getByRole('button', { name: 'Retry', exact: true }).click();
    const empty = account.getByText('No passkeys yet.');
    await empty.waitFor();
    assert.equal(
      await account.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
    const add = account.getByRole('button', { name: 'Add a passkey' });
    await account.route(
      '**/passkey/generate-register-options*',
      (route: { fulfill: (response: object) => Promise<void> }) =>
        route.fulfill({ status: 403, json: { code: 'SESSION_NOT_FRESH' } }),
      { times: 1 },
    );
    const bar = account.getByRole('banner');
    const failure = bar.getByRole('alert');
    const success = bar.getByRole('status');
    const dismiss = bar.getByRole('button', { name: 'Dismiss notification' });
    await add.click();
    await failure.filter({ hasText: /Sign out and sign back in/ }).waitFor();
    await dismiss.click();
    await failure.waitFor({ state: 'hidden' });
    await add.click();
    await success.filter({ hasText: /Passkey added/ }).waitFor();
    assert.equal(await dismiss.count(), 1);
    await account.keyboard.press('Escape');
    await success.waitFor({ state: 'hidden' });
    const remove = account.getByRole('button', { name: /Remove Passkey/ });
    await remove.waitFor();
    const dialog = account.getByRole('alertdialog', { name: 'Remove passkey?' });
    await remove.click();
    await dialog.getByRole('button', { name: 'Cancel' }).and(account.locator(':focus')).waitFor();
    await account.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await remove.and(account.locator(':focus')).waitFor();
    assert.equal(await db.passkey.count({ where: { userId: 'paid' } }), 1);
    await add.click();
    await failure.filter({ hasText: /already registered/ }).waitFor();
    assert.equal(await dismiss.count(), 1);
    const header = await bar.boundingBox();
    const bounds = await failure.boundingBox();
    assert.ok(header && bounds && bounds.y >= header.y + header.height);
    assert.ok(
      bounds &&
        bounds.x >= 0 &&
        bounds.x + bounds.width <= 390 &&
        bounds.y >= 0 &&
        bounds.y + bounds.height <= 820,
    );
    assert.equal(await remove.count(), 1);
    // Enroll a second device, remove only its key, then use the original.
    const second = await ctx.newPage();
    second.setDefaultTimeout(6000);
    await attachDevice(second);
    await second.goto(origin + '/settings');
    await second.getByRole('button', { name: 'Add a passkey' }).click();
    const buttons = second.getByRole('button', { name: /Remove Passkey/ });
    await buttons.nth(1).waitFor();
    await second.route(
      '**/passkey/delete-passkey',
      (route: { fulfill: (response: object) => Promise<void> }) =>
        route.fulfill({ status: 503, json: { message: 'Unavailable' } }),
      { times: 1 },
    );
    await buttons.first().click();
    const retryDialog = second.getByRole('alertdialog', { name: 'Remove passkey?' });
    const confirmRemoval = retryDialog.getByRole('button', { name: 'Remove passkey' });
    await confirmRemoval.click();
    await retryDialog
      .getByRole('alert')
      .filter({ hasText: /Couldn’t remove/ })
      .waitFor();
    assert.equal(await db.passkey.count({ where: { userId: 'paid' } }), 2);
    await confirmRemoval.click();
    await retryDialog.waitFor({ state: 'hidden' });
    await second.getByText(/Passkey removed/).waitFor();
    assert.equal(await db.passkey.count({ where: { userId: 'paid' } }), 1);
    await second.close();
    // Another tab signs in to a different account. Stall its list while this tab revalidates.
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await account.route('**/passkey/list-user-passkeys', async (route: { continue: () => Promise<void> }) => {
      await pending;
      await route.continue();
    });
    await login('free');
    const reload = account.waitForRequest('**/passkey/list-user-passkeys');
    await account.evaluate(() => window.dispatchEvent(new Event('online')));
    await reload;
    assert.equal(await dismiss.count(), 0);
    assert.equal(await remove.count(), 0);
    resume();
    await empty.waitFor();
    await account.unroute('**/passkey/list-user-passkeys');
    await ctx.clearCookies();
    await account.emulateMedia({ colorScheme: 'dark' });
    const destination = origin + '/settings?from=login#security';
    await account.goto(destination);
    await account.getByLabel('Email', { exact: true }).waitFor();
    assert.ok(await account.locator('#email:focus').count());
    const signIn = account.getByRole('button', { name: 'Sign in with a passkey' });
    // A previously enrolled credential cannot restore a suspended account.
    await db.user.update({ where: { id: 'paid' }, data: { suspendedAt: new Date() } });
    const sessionsBefore = await db.session.count({ where: { userId: 'paid' } });
    await signIn.click();
    await account.getByText(/Passkey sign-in didn’t finish/).waitFor();
    assert.equal(await db.session.count({ where: { userId: 'paid' } }), sessionsBefore);
    await db.user.update({ where: { id: 'paid' }, data: { suspendedAt: null } });
    await signIn.focus();
    await account.keyboard.press('Enter');
    await account.waitForURL(destination);
    await remove.click();
    await dialog.getByRole('button', { name: 'Remove passkey' }).click();
    await account.getByText('No passkeys yet.').waitFor();
    await ctx.clearCookies();
    await account.reload();
    await account.locator('#email').fill('paid@example.invalid');
    await signIn.click();
    await account.getByText(/Passkey sign-in didn’t finish/).waitFor();
    assert.equal(await account.locator('#email').inputValue(), 'paid@example.invalid');
    await account.locator('input[name=password]').fill(password);
    await account.getByRole('button', { name: 'Sign in', exact: true }).click();
    await account.waitForURL(destination);
    await account.addInitScript(() =>
      Object.defineProperty(window, 'PublicKeyCredential', { value: undefined }),
    );
    await account.reload();
    await account.getByText(/Use a browser that supports passkeys/).waitFor();
    assert.equal(await add.count(), 0);
    await ctx.clearCookies();
    await account.reload();
    await account.locator('#email').waitFor();
    assert.equal(await signIn.count(), 0);
  });
});
