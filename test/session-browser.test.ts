import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
const engine = process.env.DESIGN_BROWSER;

const origin = 'https://fixture.azurewebsites.net';
type Reply = { status?: number; body?: string; json?: object | null; contentType?: string };

async function sessionPage(t: test.TestContext, respond: (path: string, url: URL) => Reply) {
  assert.ok(engine && ['chromium', 'firefox', 'webkit'].includes(engine));
  const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 360, height: 720 } });
  page.setDefaultTimeout(6000);
  await page.route(
    '**/*',
    async (route: { request(): { url(): string }; fulfill(options: object): Promise<void> }) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.fulfill({ status: 404 });
      const path = url.pathname;
      if (path === '/') return route.fulfill({ path: 'dist/index.html' });
      if (/^\/assets\/[\w.-]+$/.test(path)) return route.fulfill({ path: 'dist' + path });
      return route.fulfill(respond(path, url));
    },
  );
  await page.goto(origin);
  return page;
}

test(
  'Azure session recovery offers interactive sign-in after one failed refresh',
  { skip: !engine },
  async (t) => {
    const requests: string[] = [];
    let denied = true;
    const page = await sessionPage(t, (path, url) => {
      if (path === '/api/auth/get-session' || path === '/.auth/refresh') {
        requests.push(path);
        return denied ? { status: 403, body: 'Forbidden' } : { json: null };
      }
      if (path === '/.auth/login/aad') {
        assert.equal(url.searchParams.get('post_login_redirect_uri'), '/');
        denied = false;
        return { body: 'Microsoft sign-in fixture' };
      }
      return { status: 404 };
    });
    const login = page.getByRole('link', { name: 'Sign in with Microsoft' });
    await login.waitFor();
    assert.deepEqual(requests, ['/api/auth/get-session', '/.auth/refresh']);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.keyboard.press(engine === 'webkit' ? 'Alt+Tab' : 'Tab');
    assert.ok(await login.evaluate((el: HTMLElement) => el === document.activeElement));
    await page.keyboard.press('Enter');
    await page.getByText('Microsoft sign-in fixture').waitFor();
    await page.goto(origin + '/#token=synthetic');
    await page.getByRole('link', { name: 'Create a free account' }).waitFor();
    assert.equal(page.url(), origin + '/');
    assert.equal(await page.locator('a[href*="synthetic"]').count(), 0);
  },
);

test(
  'a failed logout hides the old account across reload without an offline download',
  { skip: !engine },
  async (t) => {
    let denial = 503;
    let loggedIn = true;
    const page = await sessionPage(t, (path) => {
      if (denial === 403 && path.startsWith('/api/auth/')) return { status: 403, body: 'Forbidden' };
      if (path === '/.auth/refresh') return { status: 403 };
      if (path === '/api/auth/get-session')
        return {
          json: loggedIn
            ? {
                catalog: { full: false },
                session: { id: 'synthetic', expiresAt: new Date(Date.now() + 3600000) },
                user: { id: 'collector', name: 'Tester', email: 'test@example.invalid' },
              }
            : null,
        };
      if (path === '/api/auth/sign-out') {
        if (denial === 200) return { status: 200, contentType: 'text/html', body: 'Sign in' };
        if (denial) return { status: denial, json: { message: 'unavailable' } };
        loggedIn = false;
        return { json: { success: true } };
      }
      if (path === '/api/plants')
        return { json: { plants: [], total: 0, totalPages: 1, page: 1, limit: 20 } };
      return { json: [] };
    });
    const account = page.getByRole('button', { name: 'Account menu' });
    const landing = page.getByRole('link', { name: 'Create a free account' });
    await account.click();
    const failed = page.waitForResponse(origin + '/api/auth/sign-out');
    await page.getByRole('menuitem', { name: 'Sign Out' }).click();
    assert.equal((await failed).status(), 503);
    await landing.waitFor();
    await page.reload();
    await landing.waitFor();
    assert.equal(await account.count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('violetteer:logout')), 'pending');
    denial = 403;
    await page.reload();
    await page.getByRole('link', { name: 'Sign in with Microsoft' }).waitFor();
    assert.equal(await account.count(), 0);
    denial = 200;
    const portal = page.waitForResponse(origin + '/api/auth/sign-out');
    await page.reload();
    await portal;
    await landing.waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('violetteer:logout')), 'pending');
    denial = 0;
    await page.reload();
    await page.waitForFunction(() => !localStorage.getItem('violetteer:logout'));
    assert.equal(loggedIn, false);
    await landing.waitFor();
  },
);
