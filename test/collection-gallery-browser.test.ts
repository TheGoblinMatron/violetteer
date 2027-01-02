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
  app.get(['/collections', '/plant/1', '/list/:id'], (_req, res) =>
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
        name: 'Window sill',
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
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
      data = snapshot;
      await page.goto(origin + '/collections');
      const cards = page.locator('.collection-card');
      await cards.first().waitFor();
      assert.equal(await cards.count(), 3);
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
        await page.getByRole('button', { name: '+4 more' }).click();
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
