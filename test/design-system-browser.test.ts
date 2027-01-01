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
    app.get(['/reset-password', '/plant/1', '/list/1'], (_req, res) =>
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
    const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' });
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

    await t.test('cultivar creation and shared plant notes focus the selected editor', async () => {
      const plant = { id: 1, name: 'Violet', photos: [], plantTags: [] };
      const userPlant = { id: 2, catalogPlantId: plant.id, catalogPlant: plant };
      const lists = ['Collection', 'Favorites'].map((name, index) => ({
        id: index + 1,
        name,
        listPlants: [{ id: index + 10, userPlantId: userPlant.id, userPlant }],
      }));
      session = {
        catalog: { full: true, expiresAt: new Date(Date.now() + 3600000) },
        session: { id: 'synthetic', expiresAt: new Date(Date.now() + 3600000) },
        user: { isAdmin: true, id: 'collector', name: 'Tester', email: 'test@example.invalid' },
      };
      app.get('/api/lists', (_req, res) => res.json(lists));
      app.get('/api/user-plants', (_req, res) => res.json([userPlant]));
      app.get('/api/plants/all', (_req, res) => res.json([plant]));
      app.get('/api/plants/1', (_req, res) => res.json(plant));
      app.get('/api/tags', (_req, res) => res.json([]));
      app.get('/api/plants', (_req, res) =>
        res.json({ plants: [plant], total: 1, totalPages: 1, page: 1, limit: 20 }),
      );
      await page.goto(origin);
      const create = page.getByRole('button', { name: 'Add plant' });
      await create.press('Enter');
      await page.getByRole('dialog').locator('input:focus').waitFor();
      assert.ok(
        await page
          .getByLabel('Cultivar Name', { exact: false })
          .evaluate((input: HTMLInputElement) => input === document.activeElement),
      );
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });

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
