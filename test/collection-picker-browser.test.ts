import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import express from 'express';

const engine = process.env.DESIGN_BROWSER;
test('collection picker and proposal filter', { skip: !engine }, async (t) => {
  assert.ok(engine && ['chromium', 'firefox', 'webkit'].includes(engine));
  const browser = await createRequire(import.meta.url)('playwright-core')[engine].launch();
  t.after(() => browser.close());
  const app = express();
  app.use(express.json());
  app.use(express.static('dist', { dotfiles: 'allow' }));
  app.get(['/list/2', '/admin/name-reviews'], (_req, res) =>
    res.sendFile('index.html', { root: 'dist', dotfiles: 'allow' }),
  );
  const admin = {
    catalog: { full: true, expiresAt: new Date(Date.now() + 3600000) },
    session: { id: 'synthetic', expiresAt: new Date(Date.now() + 3600000) },
    user: { isAdmin: true, id: 'collector', name: 'Tester', email: 'test@example.invalid' },
  };

  let session: object = admin;
  app.get('/api/auth/get-session', (_req, res) => res.json(session));
  const entries: object[] = [];
  let failRefresh = false;
  app.get('/api/lists', (_req, res) =>
    failRefresh ? res.sendStatus(503) : res.json([{ id: 2, name: 'Favorites', listPlants: entries }]),
  );
  app.get('/api/user-plants', (_req, res) => res.json([]));
  const plant = { id: 1, name: 'Violet' };
  const suggestions = [
    plant,
    {
      ...plant,
      id: 7,
      name: 'Blue Moon',
      primaryPhoto: { thumbnailUrl: '/violet.svg', imageUrl: '/full.jpg' },
    },
    { ...plant, id: 8, name: 'Rose', primaryPhoto: { thumbnailUrl: '/missing.jpg' } },
  ];
  const twins = [10, 11].map((id) => ({ id, name: 'Twilight', regNum: String(id) }));
  let catalogReads = 0;
  let failCatalog = false;
  app.get('/api/plants/all', (_req, res) => {
    catalogReads++;
    if (failCatalog) return res.sendStatus(503);
    res.json([...suggestions, ...twins]);
  });
  let failDefaults = false;
  app.get('/api/plants', (req, res) => {
    if (failDefaults && !req.query.search) return res.sendStatus(503);
    const plants = !req.query.search ? suggestions : [plant];
    res.json({ plants, total: plants.length, totalPages: 1, page: 1, limit: 20 });
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  const origin = `http://127.0.0.1:${address.port}`;
  await t.test('proposal filter keeps its chevron clear of the selected text', async () => {
    let failed = true;
    app.get('/api/admin/name-reviews', (_req, res) => {
      if (failed) return res.status(500).json({ error: 'Review unavailable' });
      res.json([]);
    });
    await page.goto(origin + '/admin/name-reviews');
    await page.getByText('Review unavailable', { exact: false }).waitFor();
    failed = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByText('All proposals have been reviewed.').waitFor();
    const filter = page.getByRole('combobox', { name: 'Proposal type' });
    await filter.focus();
    await filter.selectOption('english');
    await page.getByText('No proposals match these filters.').waitFor();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await page.waitForFunction(
          (mode: string) => getComputedStyle(document.documentElement).colorScheme === mode,
          colorScheme,
        );
        assert.ok(
          await filter.evaluate((select: HTMLSelectElement) => {
            const style = getComputedStyle(select);
            const context = document.createElement('canvas').getContext('2d')!;
            context.font = style.font;
            const textWidth = context.measureText(select.selectedOptions[0].text).width;
            return (
              style.backgroundImage !== 'none' &&
              parseFloat(style.paddingRight) > parseFloat(style.backgroundSize) &&
              textWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) <= select.clientWidth
            );
          }),
        );
      }
    }
    await page.keyboard.press('Tab');
    assert.ok(
      await page
        .getByRole('searchbox', { name: 'Search proposals' })
        .evaluate((input: HTMLInputElement) => input === document.activeElement),
    );
    await page.setViewportSize({ width: 390, height: 820 });
  });
  await t.test('free accounts can select defaults and search without loading the full catalog', async () => {
    session = { ...admin, catalog: { full: false, expiresAt: null } };
    const requests: string[] = [];
    const record = (request: { url(): string }) => requests.push(request.url());
    page.on('request', record);
    try {
      await page.goto(origin + '/list/2');
      await page.getByRole('button', { name: 'Add Plants' }).click();
      const picker = page.getByRole('dialog', { name: 'Add Plants to List' });
      await picker.getByText('Browse plants').waitFor();
      assert.equal(await picker.locator('img').count(), 0);
      await picker.getByRole('checkbox', { name: 'Blue Moon' }).check();
      const field = picker.getByRole('textbox');
      await field.fill('Alias');
      await picker.getByText('1 match').waitFor();
      await field.press('Enter');
      await picker.getByText('2 selected').waitFor();
      await field.clear();
      await picker.getByText('Browse plants').waitFor();
      assert.ok(await picker.getByRole('checkbox', { name: 'Violet' }).isChecked());
      assert.ok(!requests.some((url) => url.includes('/api/plants/all')));
      await field.press('Escape');
      await picker.waitFor({ state: 'hidden' });
    } finally {
      page.off('request', record);
      session = admin;
    }
  });

  await t.test(
    'failed suggestions retry, ambiguous names require a choice and Escape discards it',
    async (t) => {
      t.after(() => {
        failDefaults = false;
        failCatalog = false;
      });
      await page.goto(origin + '/list/2');
      const picker = page.getByRole('dialog', { name: 'Add Plants to List' });
      const field = picker.getByRole('textbox');
      failDefaults = true;
      await page.getByRole('button', { name: 'Add Plants' }).press('Enter');
      await picker.getByRole('alert').waitFor();
      await field.and(page.locator(':focus')).waitFor();
      failDefaults = false;
      await picker.getByRole('button', { name: 'Retry' }).click();
      await picker.getByText('Popular plants').waitFor();
      assert.equal(catalogReads, 0);
      failCatalog = true;
      await field.fill('Twilight');
      await picker.getByRole('alert').waitFor();
      failCatalog = false;
      await picker.getByRole('button', { name: 'Retry' }).click();
      await picker.getByText('2 matches').waitFor();
      await field.fill('Twil');
      await picker.getByText('2 matches').waitFor();
      assert.equal(catalogReads, 2);
      await field.fill('Twilight');
      await field.press('Enter');
      await picker.getByText('0 selected').waitFor();
      await picker.getByRole('checkbox', { name: 'Twilight (#11)' }).check();
      await field.clear();
      await picker.getByText('Popular plants').waitFor();
      await picker.getByRole('button', { name: 'Twilight (#11)' }).press('Delete');
      await picker.getByText('0 selected').waitFor();
      await picker.getByRole('checkbox', { name: 'Rose' }).check();
      await page.keyboard.press('Escape');
      await picker.waitFor({ state: 'hidden' });
    },
  );

  await t.test('plant selections survive searches and only failed additions are retried', async () => {
    const links: number[] = [];
    const created: unknown[] = [];
    app.post('/api/user-plants', (req, res) => {
      created.push(req.body);
      const catalogPlant = suggestions.find((item) => item.id === req.body.catalogPlantId) ?? null;
      res.json({ id: req.body.catalogPlantId ?? 9, catalogPlant, ...req.body });
    });
    app.post('/api/lists/2/user-plants/:id', (req, res) => {
      const id = Number(req.params.id);
      links.push(id);
      if (id === 9 && links.length === 3) return res.sendStatus(500);
      const catalogPlant = suggestions.find((item) => item.id === id) ?? null;
      entries.push({
        id,
        userPlantId: id,
        userPlant: {
          id,
          catalogPlantId: catalogPlant?.id ?? null,
          catalogPlant,
          customName: catalogPlant ? null : 'My NOID',
        },
      });
      res.json({ id, userPlantId: id });
    });
    await page.goto(origin + '/list/2');
    const open = page.getByRole('button', { name: 'Add Plants' });
    const picker = page.getByRole('dialog', { name: 'Add Plants to List' });
    const ok = picker.getByRole('button', { name: 'OK', exact: true });
    const moon = picker.getByRole('checkbox', { name: 'Blue Moon' });
    const field = picker.getByRole('textbox');
    await open.click();
    const thumbnail = picker.locator('img[src="/violet.svg"]');
    await thumbnail.evaluate((image: HTMLImageElement) => image.decode());
    await picker.locator('img[src="/missing.jpg"]').waitFor({ state: 'detached' });
    assert.equal(await picker.locator('img').count(), 1);
    assert.equal(await picker.locator('.missing-photo').count(), 2);
    for (const [width, colorScheme] of [
      [320, 'dark'],
      [1100, 'light'],
    ] as const) {
      await page.setViewportSize({ width, height: 700 });
      await page.emulateMedia({ colorScheme });
      const photo = await thumbnail.boundingBox();
      const checkbox = await moon.boundingBox();
      const name = await picker.getByText('Blue Moon', { exact: true }).boundingBox();
      assert.ok(checkbox.x + checkbox.width <= photo.x && photo.x + photo.width <= name.x);
      for (const label of ['Violet', 'Rose']) {
        const other = await picker.getByText(label, { exact: true }).boundingBox();
        assert.equal(other.x, name.x);
      }
    }
    await thumbnail.click();
    assert.ok(await moon.isChecked());
    await picker.getByText('Cancel').click();
    await open.click();
    await moon.waitFor();
    assert.ok(await ok.isDisabled());
    await field.fill('Blue Moon');
    await thumbnail.waitFor();
    await moon.check();
    await field.fill('Rose');
    await field.press('Enter');
    await field.fill('My NOID');
    await picker.getByRole('checkbox', { name: /custom plant/ }).check();
    await field.clear();
    await picker.getByText('3 selected').waitFor();
    assert.ok(await moon.isChecked());
    assert.deepEqual(created, []);
    assert.deepEqual(links, []);
    failRefresh = true;
    await ok.click();
    await picker.getByRole('alert').waitFor();
    await picker.getByText('1 selected').waitFor();
    assert.ok(await moon.isDisabled());
    assert.deepEqual(links, [7, 8, 9]);
    await field.fill('My NOID');
    const custom = picker.getByRole('checkbox', { name: /custom plant/ });
    await custom.uncheck();
    assert.ok(await ok.isDisabled());
    await custom.check();
    await ok.click();
    await picker.waitFor({ state: 'hidden' });
    await page.getByRole('heading', { name: 'Favorites (3)' }).waitFor();
    assert.deepEqual(links, [7, 8, 9, 9]);
    assert.deepEqual(created, [{ catalogPlantId: 7 }, { catalogPlantId: 8 }, { customName: 'My NOID' }]);
  });
});
