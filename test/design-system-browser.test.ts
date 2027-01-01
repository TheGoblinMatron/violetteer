import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { getContrastRatio } from '@mui/material/styles';
import express from 'express';

// Like the offline lifecycle suite, use an existing browser installation.
const engine = process.env.DESIGN_BROWSER;
test(
  'home action contrast and initial focus across account and plant forms',
  { skip: !engine },
  async (t) => {
    assert.ok(engine && ['chromium', 'firefox', 'webkit'].includes(engine));
    const playwright = createRequire(import.meta.url)('playwright-core');
    const browser = await playwright[engine].launch();
    t.after(() => browser.close());
    const app = express();
    let session: object | null = null;
    app.get('/api/auth/get-session', (_req, res) => res.json(session));
    app.post('/api/auth/request-password-reset', (_req, res) => res.json({ status: true }));
    app.use(express.static('dist', { dotfiles: 'allow' }));
    app.get(['/reset-password', '/plant/1', '/plant/new', '/plant/:id/edit', '/list/1'], (_req, res) =>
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
    const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    const origin = `http://127.0.0.1:${address.port}`;
    const focused = (id: string) => page.locator('#' + id + ':focus').waitFor();
    await page.goto(origin + '/?q=violet');
    const signIn = page.getByRole('link', { name: 'Sign in', exact: true });
    const register = page.getByRole('link', { name: 'Create a free account' });
    await register.waitFor();
    assert.equal(await signIn.count(), 2);
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        await page.waitForFunction(
          (mode: string) => getComputedStyle(document.documentElement).colorScheme === mode,
          colorScheme,
        );
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        for (const action of [signIn.first(), signIn.last(), register]) {
          const expected = action === register ? '/register' : '/login';
          await page.mouse.move(0, 0);
          for (const hover of [false, true]) {
            if (hover) await action.hover();
            const { ink, fill, border, borderWidth, surface } = await action.evaluate(
              (button: HTMLElement) => {
                const style = getComputedStyle(button);
                let parent = button.parentElement!;
                while (
                  parent.parentElement &&
                  getComputedStyle(parent).backgroundColor === 'rgba(0, 0, 0, 0)'
                )
                  parent = parent.parentElement;
                return {
                  ink: style.color,
                  fill: style.backgroundColor,
                  border: style.borderColor,
                  borderWidth: parseFloat(style.borderWidth),
                  surface: getComputedStyle(parent).backgroundColor,
                };
              },
            );
            const state: string = `${engine} ${width} ${colorScheme} ${expected} hover=${hover}`;
            assert.ok(getContrastRatio(ink, fill === 'rgba(0, 0, 0, 0)' ? surface : fill) >= 4.5, state);
            if (action !== register)
              assert.ok(borderWidth > 0 && getContrastRatio(border, surface) >= 3, state);
          }
          await page.keyboard.press('Tab');
          await action.focus();
          assert.ok(
            await action.evaluate(
              (button: HTMLElement) => parseFloat(getComputedStyle(button).outlineWidth) >= 2,
            ),
          );
          await page.keyboard.press('Enter');
          await page.waitForURL('**' + expected + '?q=violet');
          await focused(action === register ? 'name' : 'email');
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
          const password = page.locator('input[name=password]');
          await page.getByRole('button', { name: 'Show password' }).click();
          assert.equal(await password.getAttribute('type'), 'text');
          await page.getByRole('button', { name: 'Hide password' }).click();
          assert.equal(await password.getAttribute('type'), 'password');
          await page.goBack();
          await register.waitFor();
        }
      }
    }

    await page.setViewportSize({ width: 390, height: 820 });
    await signIn.first().click();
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

    await page.goto(origin + '/reset-password');
    await page.getByRole('alert').waitFor();
    assert.equal(await page.locator('input').count(), 0);
    await page.goto(origin + '/reset-password?token=synthetic');
    await focused('password');
    await page.keyboard.type('first-value');
    await page.locator('#confirm').fill('other-value');
    await page.keyboard.press('Enter');
    await page.getByText('Passwords do not match.').waitFor();
    await focused('confirm');

    await t.test('catalog editor navigation, saves, access and plant note focus', async () => {
      const plant = { id: 1, name: 'Violet', regDate: '1982-08-12', photos: [], plantTags: [] };
      const userPlant = { id: 2, catalogPlantId: plant.id, catalogPlant: plant };
      const lists = ['Collection', 'Favorites'].map((name, index) => ({
        id: index + 1,
        name,
        listPlants: [{ id: index + 10, userPlantId: userPlant.id, userPlant }],
      }));
      const admin = {
        catalog: { full: true, expiresAt: new Date(Date.now() + 3600000) },
        session: { id: 'synthetic', expiresAt: new Date(Date.now() + 3600000) },
        user: { isAdmin: true, id: 'collector', name: 'Tester', email: 'test@example.invalid' },
      };
      session = admin;
      app.get('/api/lists', (_req, res) => res.json(lists));
      app.get('/api/user-plants', (_req, res) => res.json([userPlant]));
      app.get('/api/plants/all', (_req, res) => res.json([plant]));
      app.get('/api/plants/1', (_req, res) => res.json(plant));
      app.get('/api/tags', (_req, res) => res.json([]));
      app.get('/api/plants', (_req, res) =>
        res.json({ plants: [plant], total: 1, totalPages: 1, page: 1, limit: 20 }),
      );
      const catalog = origin + '/?q=violet';
      await page.goto(catalog);
      const create = page.getByRole('button', { name: 'Add plant' });
      const cancel = page.getByRole('button', { name: 'Cancel' });
      const name = page.getByRole('textbox', { name: 'Cultivar Name' });
      const submit = page.getByRole('button', { name: 'Add to Catalog' });
      await create.press('Enter');
      await page.waitForURL(origin + '/plant/new');
      await page.locator('input:focus').waitFor();
      assert.ok(await name.evaluate((input: HTMLInputElement) => input === document.activeElement));
      assert.equal(await page.getByRole('dialog').count(), 0);
      await page.keyboard.type('   ');
      assert.ok(await submit.isDisabled());
      await page.keyboard.press('Tab');
      assert.ok(
        await page
          .getByLabel('AVSA Registration Number')
          .evaluate((input: HTMLInputElement) => input === document.activeElement),
      );
      await cancel.click();
      await page.waitForURL(catalog);

      app.use(express.json());
      let attempts = 0;
      app.post('/api/plants', (req, res) => {
        attempts++;
        if (attempts === 1) return res.sendStatus(500);
        res.json({ ...req.body, id: 2 });
      });
      app.get('/api/plants/2', (_req, res) => res.json({ ...plant, id: 2, name: 'New Violet' }));
      await create.click();
      await name.fill('New Violet');
      const registrationDate = page.getByLabel('Registration Date');
      assert.equal(await registrationDate.getAttribute('type'), 'date');
      assert.equal(await registrationDate.inputValue(), '');
      const dateColor = () =>
        registrationDate.evaluate((input: HTMLInputElement) => getComputedStyle(input).color);
      const hintColor = await dateColor();
      if (engine === 'chromium') {
        await registrationDate.focus();
        await page.keyboard.type('08121982');
        assert.equal(await registrationDate.inputValue(), '1982-08-12');
        await registrationDate.evaluate((input: HTMLInputElement) => input.showPicker());
        await page.keyboard.press('Escape');
      } else {
        await registrationDate.fill('1982-08-12');
      }
      await registrationDate.blur();
      assert.notEqual(await dateColor(), hintColor);
      await submit.click();
      await page.getByText(/Could not save changes/).waitFor();
      assert.equal(await name.inputValue(), 'New Violet');
      assert.equal(await registrationDate.inputValue(), '1982-08-12');
      const post = page.waitForRequest('**/api/plants');
      await submit.click();
      const payload = (await post).postDataJSON();
      assert.equal(payload.name, 'New Violet');
      assert.equal(payload.regDate, '1982-08-12');
      await page.waitForURL(origin + '/plant/2');
      assert.equal(attempts, 2);
      await page.goBack();
      await page.waitForURL(catalog);

      app.put('/api/plants/1', (req, res) => {
        if (req.body.name !== plant.name)
          return res
            .set('X-Catalog-Conflict', 'review')
            .status(409)
            .json({ error: 'Registry review required.' });
        res.json({ ...plant, ...req.body });
      });
      await page.goto(origin + '/plant/1');
      const edit = page.getByTitle('Edit', { exact: true });
      await edit.click();
      await page.waitForURL(origin + '/plant/1/edit');
      await page.locator('h1:focus').waitFor();
      assert.equal(await page.getByRole('dialog').count(), 0);
      assert.equal(await name.inputValue(), plant.name);
      await name.fill('Discard');
      await cancel.click();
      await edit.click();
      assert.equal(await name.inputValue(), plant.name);
      await page.reload();
      await name.waitFor();
      assert.equal(await registrationDate.inputValue(), plant.regDate);
      await registrationDate.fill('');
      await registrationDate.blur();
      assert.equal(await dateColor(), hintColor);
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 820 });
        await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
      await page.setViewportSize({ width: 390, height: 820 });
      await page.getByLabel('Hybridizer').fill('Test grower');
      const save = page.getByRole('button', { name: 'Save Changes' });
      await name.fill('Proposed correction');
      await save.click();
      await page.getByText('Registry review required.').waitFor();
      assert.equal(await page.getByLabel('Hybridizer').inputValue(), 'Test grower');
      await name.fill(plant.name);
      const put = page.waitForRequest('**/api/plants/1');
      await save.click();
      const update = await put;
      assert.equal(update.method(), 'PUT');
      assert.equal(update.postDataJSON().regDate, '');
      assert.equal(update.postDataJSON().hybridizer, 'Test grower');
      await page.waitForURL(origin + '/plant/1');

      plant.regDate = '1982';
      await page.goto(origin + '/plant/1/edit');
      assert.equal(await registrationDate.inputValue(), '1982');
      await page.goto(origin + '/plant/404/edit');
      await page.getByText('Cultivar not found').waitFor();
      assert.equal(await save.count(), 0);

      session = { ...admin, catalog: { full: false, expiresAt: null } };
      await page.goto(origin + '/plant/1/edit');
      await name.waitFor();
      assert.equal(await page.getByLabel('Hybridizer').count(), 0);
      assert.equal(await registrationDate.count(), 0);
      await page.getByLabel('AVSA Registration Number').fill('789');
      const identity = page.waitForRequest('**/api/plants/1');
      await save.click();
      assert.deepEqual((await identity).postDataJSON(), { name: plant.name, regNum: '789' });
      await page.waitForURL(origin + '/plant/1');

      session = { ...admin, user: { ...admin.user, isAdmin: false } };
      await page.goto(origin + '/plant/new');
      await page.waitForURL(origin + '/');
      assert.equal(await create.count(), 0);
      await page.goto(origin + '/plant/1/edit');
      await page.waitForURL(origin + '/plant/1');
      await page.getByRole('button', { name: 'Add photo' }).click();
      assert.ok(await page.getByRole('button', { name: 'Upload Photo' }).isDisabled());
      assert.equal(await name.count(), 0);
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      session = admin;

      await page.goto(origin + '/list/1');
      await page.getByRole('button', { name: 'Edit plant notes' }).press('Enter');
      await page.locator('textarea:focus').waitFor();
      await page.goto(origin + '/plant/1');
      const add = page.getByRole('button', { name: 'Add notes...' });
      await add.first().press('Enter');
      await page.locator('textarea[aria-label="Notes in Collection"]:focus').waitFor();
      assert.equal(await page.locator('textarea:visible').count(), 1);
      await page.keyboard.type('draft');
      await add.press('Enter');
      await page.locator('textarea[aria-label="Notes in Favorites"]:focus').waitFor();
      assert.equal(await page.locator('textarea:focus').inputValue(), 'draft');
      await page.getByRole('button', { name: 'Cancel' }).click();
      assert.equal(await add.count(), 2);
    });
  },
);
