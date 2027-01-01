import express from 'express';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

// Use a separately installed Playwright and its matching browser binaries.
export async function checkBrowser(app: express.Express, url: string, password: string, server: Server) {
  const engine = process.env.OFFLINE_BROWSER!;
  assert.ok(['chromium', 'firefox', 'webkit'].includes(engine));
  const playwright = createRequire(import.meta.url)('playwright-core');
  let missingOnce = false;
  app.get('/AVSA_SEEDED-thumb', (_req, res) => {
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
    await blocked.goto(url + '/settings');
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
    await page.getByLabel('Data and listing photos').check();
    await page.getByRole('button', { name: 'Offline storage full' }).click();
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await page.getByRole('button', { name: 'Available offline' }).click();
    await page.getByText(/Listing photos · 1 of 1/).waitFor();
    await page.getByText(/Catalog photos without offline thumbnails · 1/).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(requests, 4, 'initial records, retry, photos, retry');
    await page.getByRole('button', { name: 'Available offline' }).click();
    await page.getByRole('button', { name: 'Sync now' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    assert.equal(requests, 5);
    await page.getByLabel('Data only').check();
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await page.waitForFunction(async () => !(await caches.keys()).includes('violetteer-thumbnails-v1'));
    missingOnce = true;
    await page.getByLabel('Data and listing photos').check();
    await page.getByRole('button', { name: 'Photo download incomplete' }).click();
    await page.getByText(/1 photo failed to download/).waitFor();
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await toggle.uncheck();
    await page.waitForFunction(async () => !(await caches.keys()).includes('violetteer-thumbnails-v1'));
    assert.deepEqual(await savedKeys(), []);
    await toggle.check();
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await page.getByLabel('Data and listing photos').check();
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    const refreshed = page.waitForResponse(url + '/api/v1/sync/wishlist');
    await page.goto(url + '/?q=NoMatchingVioletForThisCheck');
    assert.equal((await refreshed).status(), 304);
    await page.getByRole('button', { name: 'Available offline' }).waitFor();
    await page.getByText('No cultivars found').waitFor();
    // WebKit's emulated offline mode also blocks the service worker. Stop the origin instead.
    if (engine === 'webkit') {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    } else await ctx.setOffline(true);
    await page.goto(url + '/?q=Label');
    await page.getByText('Test Violet', { exact: false }).first().waitFor();
    await page.locator('.plant-photo img[src^="blob:"]').first().waitFor();
    await page.getByRole('button', { name: /Available offline/ }).waitFor();
    await page.goto(url + '/plant/1');
    await page.getByText('Test Violet', { exact: false }).first().waitFor();
    await page.goto(url + '/list/1');
    await page.getByText('my history', { exact: false }).first().waitFor();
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
  } finally {
    if (!server.listening) {
      server.listen(Number(new URL(url).port), '127.0.0.1');
      await once(server, 'listening');
    }
    await browser.close();
  }
}
