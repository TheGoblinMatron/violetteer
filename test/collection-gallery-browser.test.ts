import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import express from 'express';

const engine = process.env.DESIGN_BROWSER;
test('collection gallery and personal plant panel', { skip: !engine }, async (t) => {
  assert.ok(engine && ['chromium', 'firefox', 'webkit'].includes(engine));
  const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch();
  t.after(() => browser.close());
  const app = express();
  app.use(express.json());
  app.use(express.static('dist', { dotfiles: 'allow' }));
  app.get(['/collections', '/plant/1', '/list/:id', '/user/:username'], (_req, res) =>
    res.sendFile('index.html', { root: 'dist' }),
  );
  const expiresAt = new Date(Date.now() + 3600000);
  app.get('/api/auth/get-session', (_req, res) =>
    res.json({
      session: { id: 'fixture', expiresAt },
      user: { id: 'collector', name: 'Tester' },
      catalog: { full: true, expiresAt },
    }),
  );
  const plant = { id: 1, name: 'Violet' };
  const userPlant = { id: 2, catalogPlantId: 1, catalogPlant: plant };
  const lists = ['Collection', 'Favorites'].map((name, index) => ({
    id: index + 1,
    name,
    listPlants: [{ id: index + 10, userPlantId: 2, userPlant }],
  }));
  let data: object[] = lists;
  let failLists = false;
  app.get('/api/lists', (_req, res) => (failLists ? res.sendStatus(503) : res.json(data)));
  app.get('/api/user-plants', (_req, res) => res.json([userPlant]));
  app.get('/api/plants/1', (_req, res) => res.json(plant));
  app.get('/api/plants/all', (_req, res) => res.json([plant]));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  const manage = page.getByRole('button', { name: 'Manage', exact: true });
  const membershipPicker = page.getByRole('dialog', { name: 'Manage collections' });
  const saveMemberships = membershipPicker.getByRole('button', { name: 'Save', exact: true });
  await t.test('gallery separates Wishlist, searches, sorts and recovers from failed reads', async () => {
    const wishlist = { id: 10, name: 'Wishlist', listPlants: [] };
    const snapshot = [
      ...lists,
      wishlist,
      {
        id: 11,
        name: 'Window sill with a long name that wraps across several lines',
        listPlants: ['login', 'register', 'verified'].map((image, index) => ({
          id: 30 + index,
          userPlantId: userPlant.id,
          dateAdded: '2026-01-01',
          userPlant: {
            ...userPlant,
            catalogPlant: { ...plant, primaryPhoto: { imageUrl: '/' + image + '-violets.webp' } },
          },
        })),
      },
    ];
    for (const width of [320, 680, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
      data = snapshot;
      await page.goto(origin + '/collections');
      const cards = page.locator('.collection-card');
      await cards.first().waitFor();
      const currentTab = page.locator('.site-tabs [aria-current]');
      const links = page.locator('.site-tabs a');
      const bounds = await links.evaluateAll((elements: HTMLElement[]) =>
        elements.map((el) => el.getBoundingClientRect().toJSON()),
      );
      assert.equal(bounds.length, 3);
      for (const [index, link] of bounds.entries()) {
        assert.equal(link.top, bounds[0].top);
        assert.ok(link.height >= 44 && link.right <= width);
        if (index > 0) assert.ok(link.left - bounds[index - 1].right <= 24);
      }
      await currentTab.hover();
      assert.equal(
        await currentTab.evaluate((el: HTMLElement) => getComputedStyle(el).textDecorationLine),
        'none',
      );
      assert.equal(await cards.count(), 3);
      if (width === 1280) {
        for (const selector of ['.collection-info h2', '.collection-meta']) {
          const items = page.locator(selector);
          const first = await items.first().boundingBox();
          const last = await items.last().boundingBox();
          assert.ok(Math.abs(first.y - last.y) < 1, selector);
        }
      }
      assert.match(await cards.first().innerText(), /Window sill/);
      assert.equal(await cards.first().locator('img:visible').count(), width === 320 ? 1 : 3);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.getByLabel('Sort collections').selectOption('name');
      await page.getByRole('heading', { name: 'Collection', exact: true }).waitFor();
      assert.match(await cards.first().innerText(), /Collection/);
      const find = page.getByRole('searchbox', { name: 'Find a collection' });
      await find.fill('nothing');
      await page.getByRole('button', { name: 'Clear search' }).click();
      await find.fill('FAV');
      await cards.getByText('Favorites').waitFor();
      assert.equal(await cards.count(), 1);
      await cards.first().press('Enter');
      await page.waitForURL(origin + '/list/2');
      await page.goBack();
      await find.waitFor();
      assert.equal(await find.inputValue(), 'FAV');
      assert.equal(page.url(), origin + '/collections');
      await page.getByRole('link', { name: 'Wishlist', exact: true }).click();
      await page.waitForURL(origin + '/list/10');
    }

    failLists = true;
    await page.goto(origin + '/collections');
    const retry = page.getByRole('button', { name: 'Retry' });
    await retry.waitFor();
    failLists = false;
    data = [wishlist];
    await retry.click();
    await page.getByText('No collections yet').waitFor();
    await page.getByRole('link', { name: 'New collection' }).waitFor();
  });
  await t.test('profile errors retry independently of missing or private profiles', async () => {
    let unavailable = true;
    app.get('/api/users/grower', (_req, res) => {
      if (unavailable) return res.sendStatus(503);
      res.json({
        displayName: 'Test grower',
        username: 'grower',
        createdAt: '2026-01-01',
        website: 'http://example.invalid/legacy',
        selfReportedAvsaMember: true,
        socialFacebook: 'invalid',
        bio: 'Violets',
        lists: [{ id: 1, name: 'Public collection', plantCount: 1 }],
        stats: { totalPlants: 1, publicLists: 1, reviewsWritten: 0, photosContributed: 0 },
      });
    });
    await page.goto(origin + '/user/grower');
    await page.getByText('Could not load this profile.').waitFor();
    unavailable = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByRole('heading', { name: 'Test grower' }).waitFor();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
      assert.equal(await page.getByText('AVSA member (self-reported)').count(), 1);
      assert.equal(await page.locator('a[href^="http://example.invalid"]').count(), 0);
      assert.equal(await page.getByText('Public collection').count(), 1);
      assert.equal(await page.getByText('Public collection').isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await page.goto(origin + '/user/me');
    await page.getByText('Profile Not Found').waitFor();
    await page.goto(origin + '/user/missing');
    await page.getByText('Profile Not Found').waitFor();
  });

  await t.test('copy notifications keep the dismiss button beside short and wrapping messages', async () => {
    await page.goto(origin + '/plant/1');
    const copy = page.getByRole('button', { name: 'Copy catalog name' });
    const dismiss = page.getByRole('button', { name: 'Dismiss notification' });
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
      for (const fail of [false, true]) {
        await page.evaluate((fail: boolean) => {
          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
              writeText: async () => {
                if (fail) throw new Error('Clipboard unavailable');
              },
            },
          });
        }, fail);
        await copy.click();
        const message = page.locator('.notice .alert-message');
        await message.waitFor();
        assert.match(await message.innerText(), fail ? /copy it manually/ : /Name copied/);
        const text = await message.boundingBox();
        const close = await dismiss.boundingBox();
        assert.ok(close.x >= text.x + text.width - 1 && close.x + close.width <= width);
        assert.ok(Math.abs(close.y + close.height / 2 - text.y - text.height / 2) < 1);
        if (!fail) assert.ok(text.height < close.height);
        await dismiss.click();
        await dismiss.waitFor({ state: 'hidden' });
      }
    }
  });

  await t.test('notes align across a row with different plant details and note lengths', async () => {
    const names = { listing: 'Violet', additional: [{ kind: 'alias', text: 'Little Violet' }] };
    data = [
      {
        ...lists[0],
        listPlants: [
          {
            ...lists[0].listPlants[0],
            userPlant: { ...userPlant, catalogPlant: { ...plant, names, hybridizer: 'Nursery' } },
          },
          {
            id: 11,
            userPlantId: 3,
            userPlant: {
              id: 3,
              catalogPlant: { id: 4, name: 'Rose' },
              customNotes: 'Repotted in April. Check the new leaves again in May.',
            },
          },
        ],
      },
    ];
    await page.goto(origin + '/list/1');
    await page.getByText('Little Violet').waitFor();
    const notes = page.locator('.plant-notes');
    for (const width of [1280, 480, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ colorScheme: width === 480 ? 'dark' : 'light' });
      const first = await notes.first().boundingBox();
      const second = await notes.last().boundingBox();
      if (width === 320) assert.ok(second.y > first.y + first.height);
      else assert.equal(first.y, second.y);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await t.test('list load failures retry and failed note saves keep the draft', async () => {
    data = lists;
    failLists = true;
    await page.goto(origin + '/list/1');
    await page.getByText('Could not load your lists.').waitFor();
    failLists = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    const edit = page.getByRole('button', { name: 'Edit plant notes' });
    await edit.press('Enter');
    const field = page.getByLabel('Private note');
    await page.locator('textarea:focus').waitFor();
    await field.fill('Recover this draft');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await page.getByText('Could not save your note. Try again.').waitFor();
    assert.equal(await field.inputValue(), 'Recover this draft');
    await page.route('**/api/user-plants/2', (route: { fulfill(options: object): Promise<void> }) =>
      route.fulfill({ json: { ...userPlant, customNotes: 'Recover this draft' } }),
    );
    await save.click();
    await page.getByText('Recover this draft', { exact: true }).waitFor();
    await page.unroute('**/api/user-plants/2');
    await edit.click();
    await field.fill('Discard');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByText('Recover this draft', { exact: true }).waitFor();
  });

  await t.test('labels show QR and popup errors inline and recover', async () => {
    data = lists;
    const labels = await browser.newPage({
      serviceWorkers: 'block',
      viewport: { width: 320, height: 740 },
      colorScheme: 'dark',
    });
    labels.setDefaultTimeout(6000);
    try {
      await labels.addInitScript(() => {
        window.open = () => null;
        const original = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function () {
          HTMLCanvasElement.prototype.toDataURL = original;
          throw new Error('Synthetic QR failure');
        };
      });
      await labels.goto(origin + '/list/1');
      await labels.getByRole('button', { name: 'Print Labels' }).click();
      const dialog = labels.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: 'Include QR code' }).check();
      await dialog.getByText(/Could not create QR codes/).waitFor();
      const print = dialog.getByRole('button', { name: 'Print Labels' });
      assert.ok(await print.isDisabled());
      await dialog.getByRole('button', { name: 'Retry' }).click();
      await dialog.getByAltText('QR').waitFor();
      await print.click();
      await dialog.getByText(/Allow pop-ups/).waitFor();
      await dialog.getByRole('radio', { name: /Small/ }).check();
      assert.equal(await dialog.getByRole('alert').count(), 0);
      assert.equal(await dialog.getByAltText('QR').count(), 0);
    } finally {
      await labels.close();
    }
  });

  await t.test('one private note follows the plant across memberships', async () => {
    data = lists;
    await page.goto(origin + '/plant/1');
    const add = page.getByRole('button', { name: 'Add a private note' });
    await add.press('Enter');
    await page.locator('textarea:focus').waitFor();
    assert.equal(await page.locator('textarea:visible').count(), 1);
    await page.keyboard.type('draft');
    await manage.click();
    await membershipPicker.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await page.getByLabel('Private note').inputValue(), 'draft');
    await page.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await add.count(), 1);
    app.put('/api/user-plants/2', (req, res) =>
      res.json({ ...userPlant, customNotes: req.body.customNotes }),
    );
    await add.click();
    await page.getByLabel('Private note').fill('Shared private note');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Shared private note', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Favorites', exact: true }).click();
    await page.getByText('Shared private note', { exact: true }).waitFor();
  });
  await t.test(
    'personal panel limits memberships, separates Wishlist and retries only failed changes',
    async () => {
      const extra = Array.from({ length: 20 }, (_, i) => ({
        id: 100 + i,
        name: 'Shelf ' + (i + 1),
        listPlants: i < 5 ? lists[0].listPlants : [],
      }));
      const wishlist = { id: 120, name: 'Wishlist', listPlants: [] };
      let success = 0,
        attempts = 0;
      app.post('/api/lists/105/user-plants/2', (_req, res) => res.json({ id: 500 + ++success }));
      app.post('/api/lists/106/user-plants/2', (_req, res) => {
        if (++attempts === 1) return res.sendStatus(500);
        res.json({ id: 510 });
      });
      app.post('/api/lists/120/user-plants/2', (_req, res) => res.json({ id: 511 }));
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 640 });
        await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
        data = [...lists, ...extra, wishlist];
        await page.goto(origin + '/plant/1');
        await page.getByText('In 7 collections').waitFor();
        assert.equal(await page.locator('.membership-link').count(), 3);
        const more = page.getByRole('button', { name: '+4 more' });
        await more.press('Enter');
        await membershipPicker.locator('input[type=search]:focus').waitFor();
        assert.equal(await membershipPicker.getByRole('checkbox').count(), 22);
        assert.ok(await membershipPicker.getByRole('checkbox').first().isChecked());
        assert.equal(await membershipPicker.getByText('Wishlist').count(), 0);
        assert.ok(await membershipPicker.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth));
        const find = membershipPicker.getByRole('searchbox');
        await find.fill('missing');
        await membershipPicker.getByText('No matching collections.').waitFor();
        await find.fill('shelf 6');
        await membershipPicker.getByRole('checkbox').check();
        await find.fill('shelf 7');
        await membershipPicker.getByRole('checkbox').check();
        if (width === 320) {
          await membershipPicker.getByRole('button', { name: 'Cancel' }).click();
          await more.and(page.locator(':focus')).waitFor();
          assert.equal(success, 0);
          assert.equal(attempts, 0);
        }
      }
      await saveMemberships.click();
      await membershipPicker.getByRole('alert').waitFor();
      await membershipPicker.getByRole('button', { name: 'Retry' }).click();
      await page.getByText('In 9 collections').waitFor();
      assert.equal(success, 1);
      assert.equal(attempts, 2);
      await page.getByRole('button', { name: 'Add to Wishlist' }).click();
      await page.getByRole('button', { name: 'On Wishlist' }).waitFor();
      await page.getByText('In 9 collections').waitFor();
      data = [wishlist];
      await page.goto(origin + '/plant/1');
      await page.getByRole('button', { name: 'Add to collection' }).click();
      await membershipPicker.getByText('No collections yet.').waitFor();
    },
  );

  await t.test('200 collections and long names fit on a phone without hiding picker actions', async () => {
    data = Array.from({ length: 200 }, (_, index) => ({
      id: 300 + index,
      name: index === 0 ? 'A'.repeat(120) : 'Window ' + index,
      listPlants: lists[0].listPlants,
    }));
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(origin + '/collections');
    await page.getByRole('heading', { name: 'Window 199', exact: true }).waitFor();
    assert.equal(await page.locator('.collection-card').count(), 200);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.goto(origin + '/plant/1');
    await page.getByText('In 200 collections').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await manage.press('Enter');
    await membershipPicker.locator('input[type=search]:focus').waitFor();
    assert.equal(await membershipPicker.getByRole('checkbox').count(), 200);
    const find = membershipPicker.getByRole('searchbox');
    await find.fill('Window 199');
    await membershipPicker.getByRole('checkbox').press('Space');
    assert.ok(await saveMemberships.isEnabled());
    for (const action of [
      saveMemberships,
      membershipPicker.getByRole('button', { name: 'New collection' }),
    ]) {
      assert.ok(
        await action.evaluate((el: HTMLElement) => el.getBoundingClientRect().bottom <= window.innerHeight),
      );
    }
    await page.keyboard.press('Escape');
    await membershipPicker.waitFor({ state: 'hidden' });
    await page.getByText('In 200 collections').waitFor();
  });

  await t.test('a failed addition never removes the original membership', async () => {
    const target = { id: 200, name: 'Destination', listPlants: [] as object[] };
    const source = { ...lists[0], name: 'Source' };
    data = [target, source];
    const writes: string[] = [];
    app.delete('/api/lists/1/user-plants/2', (_req, res) => {
      writes.push('remove');
      source.listPlants = [];
      res.sendStatus(200);
    });
    app.post('/api/lists/200/user-plants/2', (_req, res) => {
      writes.push('add');
      if (writes.length === 1) return res.sendStatus(503);
      target.listPlants.push({ ...lists[0].listPlants[0], id: 700 });
      res.json({ id: 700 });
    });
    await page.goto(origin + '/plant/1');
    await manage.click();
    await membershipPicker.getByRole('checkbox', { name: 'Source' }).uncheck();
    await membershipPicker.getByRole('checkbox', { name: 'Destination' }).check();
    await saveMemberships.click();
    await membershipPicker.getByRole('alert').waitFor();
    assert.deepEqual(writes, ['add']);
    await membershipPicker.getByRole('button', { name: 'Retry' }).click();
    await page.getByRole('link', { name: 'Destination' }).waitFor();
    assert.deepEqual(writes, ['add', 'add', 'remove']);
    assert.equal(await page.getByRole('link', { name: 'Source' }).count(), 0);
  });
});
