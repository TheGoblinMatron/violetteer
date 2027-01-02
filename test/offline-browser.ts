import express from 'express';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

// Use a separately installed Playwright and its matching browser binaries.
export async function checkBrowser(
  app: express.Express,
  url: string,
  password: string,
  server: Server,
  collectionId: number,
) {
  const engine = process.env.OFFLINE_BROWSER!;
  assert.ok(['chromium', 'firefox', 'webkit'].includes(engine));
  const playwright = createRequire(import.meta.url)('playwright-core');
  let missingOnce = false;
  let holdPhoto: Promise<void> | undefined;
  app.get('/AVSA_SEEDED-thumb', async (_req, res) => {
    await holdPhoto;
    if (missingOnce) {
      missingOnce = false;
      return res.sendStatus(404);
    }
    res.sendFile('violet-192.png', { root: 'dist' });
  });
  app.use(express.static('dist', { dotfiles: 'allow' }));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: 'dist', dotfiles: 'allow' }));
  const browser = await playwright[engine].launch({ headless: true });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 820 },
      colorScheme: engine === 'chromium' ? 'light' : 'dark',
    });
    const login = await ctx.request.post(url + '/api/auth/sign-in/email', {
      headers: { origin: url },
      data: { email: 'paid@example.invalid', password },
    });
    assert.equal(login.status(), 200);
    const blocked = await ctx.newPage();
    await blocked.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await blocked.goto(url + '/');
    await blocked.getByRole('button', { name: 'Offline access off' }).click();
    await blocked.getByLabel('Offline access', { exact: true }).click();
    await blocked.getByText(/check browser storage permissions/i).waitFor({ timeout: 5000 });
    await blocked.close();
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const errors: string[] = [];
    page.on('pageerror', (e: Error) => errors.push(e.message));
    let requests = 0;
    page.on('request', (r: { url(): string }) => {
      if (r.url().endsWith('/sync/access')) requests++;
    });
    await page.goto(url + '/settings');
    const toggle = page.getByLabel('Offline access', { exact: true });
    // Force the final put to throw after the record writes were queued.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
        if (key === 'meta') {
          IDBObjectStore.prototype.put = put;
          throw new DOMException('invalid', 'DataCloneError');
        }
        return put.call(this, value, key);
      };
    });
    await toggle.click();
    await page.getByRole('button', { name: 'Sync failed' }).click();
    const savedKeys = () =>
      page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open('violetteer-offline');
            open.onsuccess = () => {
              const db = open.result;
              const keys = db.transaction('datasets').objectStore('datasets').getAllKeys();
              keys.onsuccess = () => resolve(keys.result);
              keys.onerror = () => reject(keys.error);
              db.close();
            };
            open.onerror = () => reject(open.error);
          }),
      );
    assert.deepEqual(await savedKeys(), []);
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await page.evaluate(() => {
      const put = Cache.prototype.put;
      Cache.prototype.put = async function () {
        Cache.prototype.put = put;
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await page.getByRole('radio', { name: 'Data and listing photos' }).check();
    await page.getByRole('button', { name: 'Offline storage full' }).click();
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await page.getByRole('button', { name: 'Available offline' }).click();
    await page.getByText(/Listing photos · 1 of 1 · 1 missing/).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(requests, 4, 'initial records, retry, photos, retry');
    await page.getByRole('button', { name: 'Available offline' }).click();
    await page.getByRole('button', { name: 'Sync now' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    assert.equal(requests, 5);
    const panel = page.locator('[role="dialog"][aria-label="Offline settings"]');
    const cloud = page.getByRole('button', { name: 'Available offline' });
    await cloud.click();
    const photos = panel.getByLabel('Data and listing photos');
    const dataOnly = panel.getByLabel('Data only');
    assert.ok(await photos.isChecked());
    // Rapid changes update selection without restarting sync or clearing saved images.
    await dataOnly.check();
    assert.ok(await panel.getByRole('button', { name: 'Sync now' }).isDisabled());
    await photos.check();
    await page.waitForTimeout(400);
    assert.equal(requests, 5);
    assert.ok(await page.evaluate(async () => (await caches.keys()).includes('violetteer-thumbnails-v1')));
    await dataOnly.check();
    await panel.getByRole('status').filter({ hasText: 'Available offline' }).waitFor();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    assert.ok(await page.getByLabel('Data only').isChecked());
    // Closing the panel can finish before the debounced preference is committed.
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('violetteer:offline') ?? 'null')?.photos === false,
    );
    await page.waitForFunction(async () => !(await caches.keys()).includes('violetteer-thumbnails-v1'));
    assert.equal(requests, 5, 'removing photos should not reload saved records');
    missingOnce = true;
    await page.getByRole('radio', { name: 'Data and listing photos' }).check();
    await page.getByRole('button', { name: 'Available offline' }).click();
    await page.getByText(/Listing photos · None saved · 2 missing/).waitFor();
    assert.equal(requests, 6, 'only the final change starts a download');
    if (engine === 'chromium') {
      await ctx.setOffline(true);
      await page.reload();
      await page.getByRole('button', { name: 'Offline · Available offline' }).waitFor();
    }
    const recovered = page.waitForResponse(url + '/AVSA_SEEDED-thumb');
    if (engine === 'chromium') await ctx.setOffline(false);
    else {
      await page.getByRole('button', { name: 'Sync now' }).click();
      await page.keyboard.press('Escape');
    }
    assert.equal((await recovered).status(), 200);
    await page.getByRole('button', { name: 'Available offline' }).click();
    await page.getByText(/Listing photos · 1 of 1/).waitFor();
    await panel.getByLabel('Offline access', { exact: true }).uncheck();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    assert.equal(await toggle.isChecked(), false);
    await page.waitForFunction(async () => !(await caches.keys()).includes('violetteer-thumbnails-v1'));
    assert.deepEqual(await savedKeys(), []);
    const browse = url + '/?q=Label';
    await page.goto(browse);
    await page.getByRole('button', { name: 'Offline access off' }).press('Enter');
    await panel.getByLabel('Offline access', { exact: true }).check();
    await panel.getByRole('status').filter({ hasText: 'Available offline' }).waitFor();
    const syncButton = panel.getByRole('button', { name: 'Sync now' });
    const position = async () => (await syncButton.boundingBox()).y;
    const before = await position();
    const measureSurface = (element: HTMLElement) => {
      const header = document.querySelector('header')!;
      const style = getComputedStyle(element);
      return {
        distinct: style.backgroundColor !== getComputedStyle(header).backgroundColor,
        background: style.backgroundColor,
        border: style.borderTopStyle,
        shadow: style.boxShadow,
        gap: element.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
      };
    };
    const surface = await panel.evaluate(measureSurface);
    assert.ok(surface.distinct);
    assert.equal(surface.border, 'solid');
    assert.ok(surface.gap > 0, 'the panel clears the wrapped mobile header');
    // Keep a download in flight long enough to exercise visible progress.
    let release!: () => void;
    holdPhoto = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await photos.check();
      await panel.getByRole('progressbar').waitFor();
      await panel.getByText(/Listing photos · 0 of 1/).waitFor();
      assert.equal(await position(), before);
    } finally {
      release();
    }
    await panel.getByText(/Listing photos · 1 of 1 · 1 missing/).waitFor();
    assert.equal(await position(), before);
    await panel.getByRole('status').filter({ hasText: 'Available offline' }).waitFor();
    const bounds = await panel.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
    await page.keyboard.press('Escape');
    await cloud.waitFor();
    assert.equal(page.url(), browse);
    const account = page.getByRole('button', { name: 'Account menu' });
    await account.press('Enter');
    const menu = page.getByRole('menu');
    await menu.getByRole('menuitem', { name: 'Settings' }).hover();
    assert.deepEqual(await menu.evaluate(measureSurface), surface);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.ok(await account.evaluate((element: HTMLElement) => element === document.activeElement));
    const refreshed = page.waitForResponse(url + '/api/v1/sync/wishlist');
    await page.goto(url + '/?q=NoMatchingVioletForThisCheck');
    assert.equal((await refreshed).status(), 304);
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await page.getByText('No cultivars found').waitFor();
    // WebKit's emulated offline mode also blocks the service worker. Stop the origin instead.
    if (engine === 'webkit') {
      // Let startup requests settle before closing all connections to simulate going offline.
      await page.waitForLoadState('networkidle');
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    } else await ctx.setOffline(true);
    // The cached view can paint before WebKit finishes its failed session
    // request. Let that request settle before navigating away from each view.
    const visitOffline = async (path: string) => {
      await page.goto(url + path);
      if (engine === 'webkit') await page.waitForLoadState('networkidle');
    };
    await visitOffline('/?q=Label');
    await page.getByText('Test Violet', { exact: false }).first().waitFor();
    await page.locator('.plant-photo img[src^="blob:"]').first().waitFor();
    await page.getByRole('button', { name: /Available offline/ }).waitFor();
    await visitOffline('/plant/1');
    await page.getByText('Test Violet', { exact: false }).first().waitFor();
    await page.getByText('my history', { exact: true }).waitFor();
    assert.ok(await page.getByRole('button', { name: /Wishlist/ }).isDisabled());
    await page.getByRole('button', { name: 'Manage', exact: true }).click();
    const memberships = page.getByRole('dialog', { name: 'Manage collections' });
    assert.ok(await memberships.getByRole('checkbox', { name: 'My Collection' }).isDisabled());
    await memberships.getByRole('button', { name: 'Close' }).click();
    await visitOffline('/collections');
    await page.locator('.collection-card img[src^="blob:"]').first().waitFor();
    assert.equal(await page.getByRole('link', { name: 'New collection' }).count(), 0);
    await visitOffline('/list/' + collectionId);
    await page.getByText('my history', { exact: false }).first().waitFor();
    if (engine === 'chromium') {
      await page.getByRole('button', { name: 'Offline · Available offline' }).click();
      await dataOnly.check();
      await panel.getByText('Listing photos · Off').waitFor();
      await panel.getByRole('status').filter({ hasText: 'Offline · Available offline' }).waitFor();
      await page.keyboard.press('Escape');
    }
    // Force reload to interrupt logout before the cleanup transaction starts.
    if (engine === 'chromium') {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            void navigator.locks.request('violetteer-sync', () => {
              resolve();
              return new Promise<void>(() => {});
            });
          }),
      );
    }
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page
      .getByText(/sign out|logout|log out/i)
      .first()
      .click();
    await page.getByRole('link', { name: 'Create a free account' }).waitFor();
    await page.reload();
    await page.getByRole('link', { name: 'Create a free account' }).waitFor();
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.landing img')?.naturalWidth);
    assert.deepEqual(await savedKeys(), ['catalog', 'photos']);
    if (engine === 'webkit') {
      server.listen(Number(new URL(url).port), '127.0.0.1');
      await once(server, 'listening');
    } else await ctx.setOffline(false);
    await page.waitForFunction(() => !localStorage.getItem('violetteer:logout'));
    await page.reload();
    await page.getByRole('link', { name: 'Create a free account' }).waitFor();
    assert.deepEqual(await savedKeys(), ['catalog', 'photos']);
    assert.equal(await page.evaluate(() => fetch('/api/auth/get-session').then((r) => r.json())), null);
    assert.deepEqual(errors, []);

    const free = await ctx.request.post(url + '/api/auth/sign-in/email', {
      headers: { origin: url },
      data: { email: 'free@example.invalid', password },
    });
    assert.equal(free.status(), 200);
    await page.goto(url + '/');
    await page.getByRole('button', { name: 'Offline access off' }).click();
    await panel.getByLabel('Offline access', { exact: true }).check();
    await panel.getByRole('status').filter({ hasText: 'Available offline' }).waitFor();
    assert.equal(await photos.count(), 0);
    assert.equal(await panel.getByText(/Listing photos/).count(), 0);
  } finally {
    if (!server.listening) {
      server.listen(Number(new URL(url).port), '127.0.0.1');
      await once(server, 'listening');
    }
    await browser.close();
  }
}
