import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { getContrastRatio } from '../src/theme.ts';
import express from 'express';
import sharp from 'sharp';
import type { Photo } from '../shared/api.ts';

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
    app.get(
      [
        '/reset-password',
        '/email-verified',
        '/future/section',
        '/user/rose',
        '/settings',
        '/admin',
        '/admin/name-reviews',
        '/plant/1',
        '/plant/new',
        '/plant/:id/edit',
        '/collections',
        '/list/1',
        '/list/2',
        '/list/new',
        '/list/:id/edit',
      ],
      (_req, res) => res.sendFile('index.html', { root: 'dist', dotfiles: 'allow' }),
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
    const neutral = { dark: 'rgb(188, 197, 192)', light: 'rgb(98, 89, 108)' };
    const textColor = (el: HTMLElement) => getComputedStyle(el).color;
    await page.goto(origin + '/?source=violet');
    const signIn = page.getByRole('link', { name: 'Sign in', exact: true });
    const register = page.getByRole('link', { name: 'Create a free account' });
    await register.waitFor();
    assert.equal(await signIn.count(), 2);
    await page.setViewportSize({ width: 1600, height: 850 });
    const pageBounds = (element: HTMLElement) => [element.offsetLeft, element.offsetWidth];
    assert.deepEqual(await page.locator('.site-nav').evaluate(pageBounds), [160, 1280]);
    assert.deepEqual(await page.locator('.landing').evaluate(pageBounds), [160, 1280]);
    await signIn.first().click();
    await focused('email');
    assert.deepEqual(await page.locator('.auth-page').evaluate(pageBounds), [320, 960]);
    await page.goBack();
    await register.waitFor();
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
          await page.waitForURL('**' + expected + '?source=violet');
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

    await page.emulateMedia({ colorScheme: 'dark' });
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
    assert.equal(await page.getByRole('link', { name: 'Back to sign in' }).evaluate(textColor), neutral.dark);
    await page.keyboard.type('test@example.invalid');
    await page.keyboard.press('Enter');
    await page.getByText('try again').click();
    await focused('email');

    await page.goto(origin + '/email-verified?login=' + encodeURIComponent('/login?returnTo=%2Fsettings'));
    await focused('email');
    assert.equal(page.url(), origin + '/login?returnTo=%2Fsettings');
    await page.goto(origin + '/email-verified?error=expired');
    await page.getByRole('heading', { name: 'Verification failed.' }).waitFor();
    await page.goto(origin + '/user/rose');
    await page.getByText('Profile Not Found').waitFor();
    assert.equal(page.url(), origin + '/user/rose');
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

    await t.test('catalog editor navigation, saves, access and plant note focus', async (t) => {
      const plant = { id: 1, name: 'Violet', regDate: '1982-08-12', photos: [] as Photo[], plantTags: [] };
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
      app.post('/api/auth/sign-in/email', (_req, res) => {
        session = admin;
        res.json({ user: admin.user, redirect: false });
      });
      let pendingRefresh: Promise<void> | undefined;
      let staleSnapshot: typeof lists | undefined;
      app.get('/api/lists', async (_req, res) => {
        const snapshot = staleSnapshot;
        staleSnapshot = undefined;
        await pendingRefresh;
        res.json(snapshot ?? lists);
      });
      app.get('/api/user-plants', (_req, res) => res.json([userPlant]));
      app.get('/api/plants/all', (_req, res) => res.json([plant]));
      app.get('/api/plants/1', (_req, res) => res.json(plant));
      app.get('/api/tags', (_req, res) => res.json([]));
      app.get('/api/plants', (_req, res) =>
        res.json({ plants: [plant], total: 1, totalPages: 1, page: 1, limit: 20 }),
      );
      const search = '?q=violet&tags=1,2&page=3#results';
      await page.goto(origin + '/' + search);
      await focused('email');
      assert.equal(page.url(), origin + '/login' + search);
      const login = async () => {
        await page.locator('#email').fill(admin.user.email);
        await page.locator('input[name=password]').fill('synthetic-password');
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      };
      await login();
      await page.waitForURL(origin + '/' + search);
      await page.getByRole('button', { name: 'Add plant' }).waitFor();
      const collectionsLink = page.getByRole('link', { name: 'Collections', exact: true });
      for (const [width, gutter] of [
        [320, 16],
        [600, 24],
        [900, 32],
        [1600, 160],
      ]) {
        await page.setViewportSize({ width, height: 820 });
        const bounds = [gutter, width - 2 * gutter];
        assert.deepEqual(await page.locator('.site-nav').evaluate(pageBounds), bounds);
        assert.deepEqual(await page.locator('.catalog').evaluate(pageBounds), bounds);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
      await page.setViewportSize({ width: 390, height: 820 });
      session = null;
      const destination = '/plant/1/edit?tab=details#registration';
      for (const path of [
        '/future/section?filter=new#details',
        '/settings',
        '/admin',
        '/admin/name-reviews',
        '/collections',
        '/list/1',
        '/plant/1',
        destination,
      ]) {
        await page.goto(origin + path);
        await focused('email');
        assert.equal(page.url(), origin + '/login?returnTo=' + encodeURIComponent(path));
      }
      await login();
      await page.waitForURL(origin + destination);
      await page.getByRole('heading', { name: 'Edit Cultivar' }).waitFor();
      await page.goto(origin + '/future/section');
      await page.getByText('Page not found.').waitFor();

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
      for (const width of [600, 1280, 390]) {
        await page.setViewportSize({ width, height: 820 });
        for (const pair of ['.habit-grid', '.identity-grid']) {
          const fields = page.locator(pair + ' .field-frame');
          const first = await fields.first().boundingBox();
          const second = await fields.last().boundingBox();
          assert.equal(first.height, second.height);
          if (width >= 600) assert.equal(first.y, second.y);
          else assert.ok(second.y > first.y + first.height);
        }
      }
      await page.keyboard.type('   ');
      assert.ok(await submit.isDisabled());
      await page.keyboard.press('Tab');
      assert.ok(
        await page
          .getByLabel('AVSA Registration Number')
          .evaluate((input: HTMLInputElement) => input === document.activeElement),
      );
      await cancel.click();
      await page.getByRole('button', { name: 'Discard changes' }).click();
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
      assert.equal(
        await page.getByRole('button', { name: 'Back to Catalog' }).evaluate(textColor),
        neutral.dark,
      );
      await edit.click();
      await page.waitForURL(origin + '/plant/1/edit');
      await page.locator('h1:focus').waitFor();
      assert.equal(await page.getByRole('dialog').count(), 0);
      assert.equal(await name.inputValue(), plant.name);
      const save = page.getByRole('button', { name: 'Save Changes' });
      const unsaved = page.getByText('Unsaved changes', { exact: true });
      assert.ok(await save.isDisabled());
      await name.fill('Discard');
      await unsaved.waitFor();
      assert.ok(await save.isEnabled());
      const warnsOnUnload = () =>
        page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      assert.ok(await warnsOnUnload());
      await name.fill(plant.name);
      assert.equal(await warnsOnUnload(), false);
      assert.ok(await save.isDisabled());
      assert.equal(await unsaved.count(), 0);
      await name.fill('Discard');
      await cancel.click();
      const keepEditing = page.getByRole('button', { name: 'Keep editing' });
      assert.equal(await keepEditing.evaluate(textColor), neutral.dark);
      await keepEditing.click();
      assert.equal(await name.inputValue(), 'Discard');
      await page.goBack();
      await page.getByRole('button', { name: 'Discard changes' }).click();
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
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForFunction(() => window.scrollY === 0);
        for (const action of [save, cancel]) {
          const bounds = await action.boundingBox();
          assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 820);
        }
      }
      await page.setViewportSize({ width: 390, height: 520 });
      await name.focus();
      await page.keyboard.press('Tab');
      const number = page.getByLabel('AVSA Registration Number');
      assert.ok(await number.evaluate((input: HTMLElement) => input === document.activeElement));
      const field = await number.boundingBox();
      const status = await unsaved.boundingBox();
      assert.ok(field && status && field.y + field.height < status.y);
      await page.setViewportSize({ width: 390, height: 820 });
      await page.getByLabel('Hybridizer').fill('Test grower');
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
      const gallery = page.locator('.cultivar-photo');
      const upload = gallery.getByRole('button', { name: 'Share photo' });
      const choose = gallery.getByRole('button', { name: 'Add community photo' });
      await gallery.getByText(/1024 × 768 px/).waitFor();
      const picker = page.waitForEvent('filechooser');
      await choose.press('Enter');
      const buffer = await sharp({ create: { width: 1200, height: 900, channels: 3, background: 'purple' } })
        .png()
        .toBuffer();
      await (await picker).setFiles({ name: 'violet.png', mimeType: 'image/png', buffer });
      const preview = gallery.getByAltText('Selected photo');
      await preview.evaluate((img: HTMLImageElement) => img.decode());
      assert.ok(await upload.isDisabled());
      for (const colorScheme of ['dark', 'light']) {
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width: 320, height: 740 });
        assert.ok(await gallery.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth));
        assert.ok(
          await gallery
            .getByRole('img')
            .evaluate((el: HTMLElement) => el.getBoundingClientRect().right <= 320),
        );
      }
      await page.keyboard.press(engine === 'webkit' ? 'Alt+Tab' : 'Tab');
      assert.ok(
        await gallery.getByRole('checkbox').evaluate((el: HTMLElement) => el === document.activeElement),
      );
      await page.keyboard.press('Space');
      const community = {
        id: 1,
        source: 'USER',
        photographerName: null,
        thumbnailUrl: null,
        imageUrl: '/community.png',
      };
      app.get('/community.png', (_req, res) => res.type('png').send(buffer));
      let finishUpload!: () => void;
      let finishImage!: () => void;
      const uploadGate = new Promise<void>((resolve) => {
        finishUpload = resolve;
      });
      const imageGate = new Promise<void>((resolve) => {
        finishImage = resolve;
      });
      app.get('/archive.png', async (_req, res) => {
        await imageGate;
        res.type('png').send(buffer);
      });
      let uploads = 0;
      app.post('/api/plants/1/photos/upload', (_req, res) => {
        if (++uploads === 1) return res.status(503).json({ error: 'Uploads temporarily disabled' });

        res.json(community);
      });
      await upload.click();
      await gallery.getByText('Uploads temporarily disabled').waitFor();
      await upload.click();
      await gallery.getByText('Awaiting review. Manage your submission in Settings.').waitFor();
      assert.equal(uploads, 2);
      assert.equal(await name.count(), 0);
      await gallery.locator('img[src="/community.png"]').evaluate((img: HTMLImageElement) => img.decode());
      session = admin;
      app.get('/api/admin/photos/pending', (_req, res) =>
        res.json({
          usage: { photos: 0, bytes: 0, maxPhotos: 50000, maxBytes: 10000000000 },
          photos: plant.photos.length ? [] : [{ ...community, plant: { name: plant.name }, pending: true }],
        }),
      );
      app.post('/api/admin/photos/1/approve', (_req, res) => {
        plant.photos.push(community);
        res.json({ id: 1 });
      });
      let paused = false;
      let suspended = false;
      const testAccount = 'grower@example.invalid';
      let failAccess = true;
      app.get('/api/admin/access', (_req, res) =>
        failAccess ? res.sendStatus(503) : res.json({ paused, revision: 0, mail: 420 }),
      );
      app.use('/api/admin/access', express.json());
      app.post('/api/admin/access/registration', (req, res) => {
        paused = req.body.paused;
        res.json({ paused, revision: 1 });
      });
      app.post('/api/admin/access/inspect', (req, res) => {
        if (req.body.email !== testAccount) return res.sendStatus(404);
        res.json({ id: 'synthetic-account', email: testAccount, suspended, updatedAt: new Date() });
      });
      app.post('/api/admin/access/suspension', (req, res) => {
        suspended = req.body.suspended;
        res.sendStatus(204);
      });
      let statsReads = 0;
      let refreshAttempts = 0;
      app.get('/api/admin/stats', (_req, res) => {
        res.json({
          totalUsers: ++statsReads,
          totalCatalogPlants: 0,
          totalCollectedPlants: 0,
          colorStats: [],
          sticktiteYearStats: [],
        });
      });
      app.post('/api/admin/stats/refresh', (_req, res) =>
        res.sendStatus(++refreshAttempts === 1 ? 503 : 204),
      );
      await page.goto(origin + '/admin');
      await t.test('failed stats refresh preserves previous values and allows retry', async () => {
        const refresh = page.getByRole('button', { name: 'Refresh Stats' });
        const grid = page.locator('.stat-grid');
        await grid.getByText('1', { exact: true }).waitFor();
        await refresh.click();
        const failure = page.getByText('Could not refresh statistics. Try again.');
        await failure.waitFor();
        assert.equal(statsReads, 1);
        assert.ok(await grid.isVisible());
        await refresh.press('Enter');
        await grid.getByText('2', { exact: true }).waitFor();
        assert.ok(await failure.isHidden());
      });
      await page.getByText('Could not load access controls.').waitFor();
      failAccess = false;
      await page.getByRole('button', { name: 'Retry', exact: true }).first().click();
      await page.getByText(/approaching the daily limit/).waitFor();
      const controls = page.getByRole('heading', { name: 'Account access' }).locator('..');
      const confirmAccess = page.getByRole('alertdialog');
      for (const [width, colorScheme] of [
        [320, 'dark'],
        [1280, 'light'],
      ] as const) {
        await page.setViewportSize({ width, height: 810 });
        await page.emulateMedia({ colorScheme });
        const toggle = paused ? 'Resume registration' : 'Pause registration';
        await controls.getByRole('button', { name: toggle }).click();
        await confirmAccess.getByRole('button', { name: 'Cancel' }).click();
        await confirmAccess.waitFor({ state: 'hidden' });
        await controls.getByRole('button', { name: toggle }).click();
        await confirmAccess.getByRole('button', { name: toggle, exact: true }).click();
        await confirmAccess.waitFor({ state: 'hidden' });
        await controls.getByText(paused ? /Registration is paused/ : /Registration is open/).waitFor();
        assert.ok(await controls.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth));
        await controls.getByRole('button', { name: 'Manage account access' }).click();
        const accountDialog = page.getByRole('dialog', { name: 'Manage account access' });
        const input = accountDialog.getByLabel('Account email');
        await input.and(page.locator(':focus')).waitFor();
        assert.ok(await input.evaluate((el: HTMLElement) => el === document.activeElement));
        await input.fill('unknown@example.invalid');
        await input.press('Enter');
        await accountDialog.getByText('No eligible account found.').waitFor();
        await input.fill(testAccount);
        await input.press(engine === 'webkit' ? 'Alt+Tab' : 'Tab');
        assert.ok(await input.evaluate((el: HTMLElement) => el !== document.activeElement));
        await accountDialog.getByRole('button', { name: 'Check account' }).click();
        await confirmAccess.getByText(testAccount).waitFor();
        const change = suspended ? 'Restore access' : 'Suspend account';
        await confirmAccess.getByRole('button', { name: change, exact: true }).click();
        await confirmAccess.waitFor({ state: 'hidden' });
        await controls.getByText(suspended ? /Account suspended/ : /Access restored/).waitFor();
      }
      assert.equal(paused, false);
      assert.equal(suspended, false);
      await page.getByText('Review submissions (1)').click();
      await page.getByRole('button', { name: 'Approve', exact: true }).click();
      await page.getByText('No photos awaiting review.').waitFor();
      await page.goto(origin + '/plant/1');
      const addArchive = gallery.getByRole('button', { name: 'Add archive photo' });
      await addArchive.click();
      const modal = page.getByRole('dialog', { name: 'Add archive photo' });
      const frame = modal.getByRole('button', { name: 'Choose photo' });
      await frame.waitFor();
      assert.ok(await frame.evaluate((el: HTMLElement) => el === document.activeElement));
      assert.equal(await gallery.locator('input[type=file]').count(), 0);
      const photographer = modal.getByLabel(/Photographer's name/);
      const savePhoto = modal.getByRole('button', { name: 'Save photo' });
      assert.ok(await savePhoto.isDisabled());
      await photographer.fill('Discard this');
      await modal.getByRole('button', { name: 'Cancel' }).click();
      await modal.waitFor({ state: 'hidden' });
      await addArchive.click();
      assert.equal(await photographer.inputValue(), '');
      for (const [width, colorScheme] of [
        [320, 'dark'],
        [1280, 'light'],
      ] as const) {
        await page.setViewportSize({ width, height: 820 });
        await page.emulateMedia({ colorScheme });
        assert.ok(await modal.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth));
      }
      await photographer.fill('Test photographer');
      const archivePicker = page.waitForEvent('filechooser');
      await frame.click();
      await (await archivePicker).setFiles({ name: 'archive.png', mimeType: 'image/png', buffer });
      await modal.getByAltText('Selected photo').evaluate((img: HTMLImageElement) => img.decode());
      assert.equal(await photographer.inputValue(), 'Test photographer');
      assert.ok(await savePhoto.isDisabled());
      await modal.getByLabel(/Attribution note/).fill('Test permission');
      const files = modal.locator('input[type=file]');
      await files.setInputFiles({ name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) });
      await modal.getByText('Choose a JPEG, PNG or WebP image.').waitFor();
      assert.ok(await savePhoto.isDisabled());
      assert.equal(await modal.getByAltText('Selected photo').count(), 0);
      await files.setInputFiles({ name: 'archive.png', mimeType: 'image/png', buffer });
      let archiveAttempts = 0;
      app.post('/api/admin/photos/archive', async (_req, res) => {
        if (++archiveAttempts === 1) return res.status(503).json({ error: 'Storage unavailable' });
        await uploadGate;
        plant.photos.push({
          ...community,
          id: archiveAttempts,
          canDelete: true,
          imageUrl: archiveAttempts === 2 ? '/archive.png' : '/missing.png',
          source: 'ARCHIVE',
          photographerName: 'Test photographer',
        });
        res.json(plant.photos.at(-1));
      });
      await savePhoto.click();
      await modal.getByText('Storage unavailable').waitFor();
      assert.equal(await photographer.inputValue(), 'Test photographer');
      const uploadRequest = page.waitForRequest('**/api/admin/photos/archive');
      await savePhoto.click();
      await uploadRequest;
      await modal.getByText('Saving photo…').waitFor();
      const cancelSave = modal.getByRole('button', { name: 'Cancel' });
      assert.ok(await cancelSave.isDisabled());
      await page.keyboard.press('Escape');
      assert.ok(await modal.isVisible());
      const imageRequest = page.waitForRequest('**/archive.png');
      finishUpload();
      await imageRequest;
      await modal.getByText('Loading photo…').waitFor();
      assert.ok(await modal.isVisible(), 'Keep the modal open until the new gallery image loads');
      assert.ok(await cancelSave.isDisabled());
      finishImage();
      await modal.waitFor({ state: 'hidden' });
      assert.equal(archiveAttempts, 2);
      await gallery.getByText('Archive photo by Test photographer').waitFor();
      const displayed = gallery.getByAltText('Violet', { exact: true });
      await displayed.evaluate((img: HTMLImageElement) => img.decode());
      assert.equal(await displayed.getAttribute('src'), '/archive.png');
      await gallery.getByRole('button', { name: 'View photo 1' }).click();
      assert.equal(await displayed.getAttribute('src'), '/community.png');

      await addArchive.click();
      await modal
        .locator('input[type=file]')
        .setInputFiles({ name: 'another.png', mimeType: 'image/png', buffer });
      await photographer.fill('Another photographer');
      await modal.getByLabel(/Attribution note/).fill('Test permission');
      await savePhoto.click();
      await modal.waitFor({ state: 'hidden' });
      await gallery.getByText(/The gallery could not load/).waitFor();
      await gallery.getByAltText('Selected photo').evaluate((img: HTMLImageElement) => img.decode());
      assert.equal(archiveAttempts, 3);

      const removed: string[] = [];
      app.delete('/api/photos/:id', (req, res) => {
        removed.push(req.params.id);
        if (removed.length === 1) return res.sendStatus(500);
        plant.photos = plant.photos.filter((photo) => photo.id !== Number(req.params.id));
        res.json({ message: 'Photo deleted' });
      });
      const remove = gallery.getByRole('button', { name: 'Delete photo' });
      const confirm = page.getByRole('alertdialog', { name: 'Delete this photo?' });
      const accept = confirm.getByRole('button', { name: 'Delete photo' });
      await remove.click();
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await confirm.waitFor({ state: 'hidden' });
      assert.deepEqual(removed, []);
      await remove.click();
      await accept.click();
      await confirm.getByText(/Could not delete/).waitFor();
      await accept.click();
      await confirm.waitFor({ state: 'hidden' });
      assert.equal(await remove.count(), 0);
      await gallery.getByRole('button', { name: 'View photo 2' }).click();
      await remove.click();
      assert.equal(await confirm.getByAltText('Photo to delete').getAttribute('src'), '/archive.png');
      await accept.click();
      await confirm.waitFor({ state: 'hidden' });
      assert.deepEqual(removed, ['3', '3', '2']);
      assert.equal(await displayed.getAttribute('src'), '/community.png');
      assert.equal(await remove.count(), 0);

      await page.goto(origin + '/list/1');
      await page.getByRole('button', { name: 'Edit plant notes' }).press('Enter');
      await page.locator('textarea:focus').waitFor();
      await page.goto(origin + '/plant/1');
      const manage = page.getByRole('button', { name: 'Manage', exact: true });
      const membershipPicker = page.getByRole('dialog', { name: 'Manage collections' });
      const saveMemberships = membershipPicker.getByRole('button', { name: 'Save', exact: true });
      const removeCollection = async () => {
        await manage.click();
        await membershipPicker.getByRole('checkbox', { name: 'Collection', exact: true }).uncheck();
        await saveMemberships.click();
        await membershipPicker.waitFor({ state: 'hidden' });
      };
      await t.test('list creation keeps a single card when a refresh finishes before the POST', async () => {
        await manage.waitFor();
        let refresh!: () => void;
        pendingRefresh = new Promise<void>((resolve) => {
          refresh = resolve;
        });
        let attempts = 0;

        app.post('/api/lists', async (req, res) => {
          if (++attempts === 1) return res.sendStatus(500);
          const list = { ...req.body, id: attempts + 1, listPlants: [] };
          lists.push(list);
          // Show the saved list through the pending read before returning the create response.
          if (attempts === 2) {
            const response = page.waitForResponse('**/api/lists');
            refresh();
            await (await response).finished();
          }
          res.json(list);
        });
        // A membership change starts a refresh while the collector creates a new list.
        app.delete('/api/lists/1/user-plants/2', (_req, res) => res.sendStatus(200));
        const read = page.waitForRequest('**/api/lists');
        await removeCollection();
        await read;
        await collectionsLink.click();
        await page.getByRole('link', { name: 'New collection' }).press('Enter');
        await page.waitForURL(origin + '/list/new');
        const title = page.getByRole('textbox', { name: 'List Name' });
        await page.locator('input:focus').waitFor();
        assert.ok(await title.evaluate((el: HTMLElement) => el === document.activeElement));
        assert.equal(await page.getByRole('dialog').count(), 0);
        const createList = page.getByRole('button', { name: 'Create List', exact: true });
        assert.ok(await createList.isDisabled());
        await page.keyboard.type('My Plantitos');
        await page.keyboard.press('Tab');
        await page.locator('textarea:focus').waitFor();
        for (const width of [320, 1280]) {
          await page.setViewportSize({ width, height: 850 });
          const scheme = width === 320 ? 'dark' : 'light';
          await page.emulateMedia({ colorScheme: scheme });
          await page.waitForFunction(
            (mode: string) => getComputedStyle(document.documentElement).colorScheme === mode,
            scheme,
          );
          assert.equal(
            await createList.evaluate((el: HTMLElement) => getComputedStyle(el).backgroundColor),
            scheme === 'dark' ? 'rgb(217, 185, 255)' : 'rgb(100, 60, 137)',
          );
          assert.equal(await cancel.evaluate(textColor), neutral[scheme]);
          await cancel.hover();
          assert.equal(await cancel.evaluate(textColor), neutral[scheme]);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        }
        await createList.click();
        await page.getByText(/Could not create the list/).waitFor();
        assert.equal(await title.inputValue(), 'My Plantitos');
        await createList.click();
        await page.waitForURL(origin + '/list/3');
        await page.getByRole('heading', { name: 'Add your first plant' }).waitFor();
        assert.equal(await collectionsLink.getAttribute('aria-current'), 'page');
        await collectionsLink.click();
        await page.getByRole('link', { name: /My Plantitos/ }).waitFor();
        assert.equal(await page.getByRole('link', { name: /My Plantitos/ }).count(), 1);
        assert.equal(attempts, 2);
        app.post('/api/lists/4/user-plants/2', (_req, res) => res.json({ id: 20, userPlantId: 2 }));
        await page.goto(origin + '/plant/1');
        const fromPlant = page.getByRole('button', { name: 'New collection', exact: true });
        await manage.click();
        await fromPlant.click();
        await cancel.click();
        await page.waitForURL(origin + '/plant/1');
        await manage.click();
        await fromPlant.click();
        await title.fill('Show plants');
        const addPlant = page.waitForRequest('**/api/lists/4/user-plants/2');
        await createList.click();
        assert.equal((await addPlant).method(), 'POST');
        await page.waitForURL(origin + '/plant/1');

        app.post('/api/lists/5/user-plants/2', (_req, res) => res.sendStatus(500));
        await manage.click();
        await fromPlant.click();
        await title.fill('New arrivals');
        await createList.click();
        await page.getByText(/List created, but the plant could not be added/).waitFor();
        assert.equal(await createList.count(), 0);
        await page.getByRole('button', { name: 'Open List' }).click();
        await page.waitForURL(origin + '/list/5');
        assert.equal(attempts, 4);
      });

      await t.test('a stale membership refresh cannot erase a newly saved list', async () => {
        await page.goto(origin + '/plant/1');
        await manage.waitFor();
        let release!: () => void;
        pendingRefresh = new Promise<void>((resolve) => {
          release = resolve;
        });
        staleSnapshot = lists.slice();
        const read = page.waitForRequest('**/api/lists');
        await removeCollection();
        await read;
        await collectionsLink.click();
        await page.getByRole('link', { name: 'New collection' }).click();
        await page.getByRole('textbox', { name: 'List Name' }).fill('Last saved');
        await page.getByRole('button', { name: 'Create List', exact: true }).click();
        await page.waitForURL(origin + '/list/6');
        const retry = page.waitForRequest('**/api/lists');
        release();
        await retry;
        await page.getByRole('heading', { name: /^Last saved/ }).waitFor();
        await page.getByRole('heading', { name: 'Add your first plant' }).waitFor();
      });

      await t.test('profile drafts and pending First Class claims stay separate', async () => {
        session = { ...admin, catalog: { full: false, expiresAt: null }, firstClassClaimsEnabled: true };
        let claimed = false;
        await page.route('**/api/users/me', (route: { fulfill(options: { json: object }): Promise<void> }) =>
          route.fulfill({ json: { displayName: 'Grower', firstClassClaimed: claimed } }),
        );
        let release!: () => void;
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        app.post('/api/v1/me/first-class', async (_req, res) => {
          await pending;
          res.status(400).json({ error: 'Ineligible' });
        });
        try {
          await page.goto(origin + '/settings');
          const name = page.getByLabel('Display Name');
          const code = page.locator('input[name=firstClass]');
          const claim = page.getByRole('button', { name: 'Claim my year' });
          await name.fill('Draft');
          await page.getByText(/Save or undo/).waitFor();
          assert.ok(await code.isDisabled());
          assert.ok(await claim.isDisabled());
          assert.equal(await name.inputValue(), 'Draft');
          await name.fill('Grower');
          await code.fill('expired');
          await claim.click();
          await page.getByText('Checking…', { exact: true }).waitFor();
          assert.ok(await name.isDisabled());
          assert.equal(await code.inputValue(), '');
          release();
          await page.getByText(/Check your First Class/).waitFor();
          assert.ok(await name.isEnabled());
          claimed = true;
          await page.reload();
          await page.getByText(/already used its provisional year/).waitFor();
          assert.equal(await code.count(), 0);
        } finally {
          release();
          await page.unroute('**/api/users/me');
          session = admin;
        }
      });

      await t.test('profile changes stay visible through retries and reset after saving', async () => {
        app.get('/api/auth/passkey/list-user-passkeys', (_req, res) => res.json([]));
        const profile = {
          displayName: 'Grower',
          username: 'grower',
          website: 'http://example.org/old',
          image: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' as string | null,
        };
        let removals = 0;
        app.delete('/api/users/me/avatar', (req, res) => {
          if (req.get('X-Catalog-Scope') !== admin.session.id + '/true') return res.sendStatus(409);
          if (++removals === 1) return res.sendStatus(503);
          profile.image = null;
          res.json({ image: null });
        });
        let profileReads = 0;
        app.get('/api/users/me', (_req, res) => {
          if (++profileReads === 1) return res.sendStatus(503);
          res.json(profile);
        });
        let inventoryStatus = 'error';
        app.get('/api/users/me/photos', (_req, res) => {
          if (inventoryStatus === 'error') return res.sendStatus(503);
          const empty = inventoryStatus === 'empty';
          res.json({
            usage: {
              photos: empty ? 0 : 1,
              bytes: empty ? 0 : 80000000,
              maxBytes: 100000000,
              maxPhotos: 500,
              warning: !empty,
            },
            photos: empty ? [] : [{ ...community, pending: true, plant: { name: 'Violet' } }],
          });
        });
        await page.goto(origin + '/settings');
        await page.getByText('Could not load your profile.').waitFor();
        assert.equal(profileReads, 1);
        await page.getByRole('button', { name: 'Retry profile', exact: true }).click();
        await page.getByText('Could not load photos.').waitFor();
        inventoryStatus = 'empty';
        await page.getByRole('button', { name: 'Retry', exact: true }).click();
        await page.getByText('No community photos yet.').waitFor();
        inventoryStatus = 'warning';
        let attempts = 0;
        let savedFields: unknown;
        app.put('/api/users/me', (req, res) => {
          if (req.get('X-Catalog-Scope') !== admin.session.id + '/true') return res.sendStatus(409);
          if ('website' in req.body) return res.status(400).json({ error: 'Legacy link resubmitted.' });
          if (++attempts === 1) return res.status(400).json({ error: 'Try saving again.' });
          savedFields = req.body;
          res.json({ ...profile, ...req.body });
        });
        await page.goto(origin + '/settings');
        await page.getByText(/used at least 80%/).waitFor();
        const manage = page.getByText('Manage photos (1)');
        await manage.focus();
        await page.keyboard.press('Enter');
        await page.getByText('Awaiting review', { exact: true }).waitFor();
        const displayName = page.getByLabel('Display Name');
        await displayName.waitFor();
        assert.ok(await save.isDisabled());
        const website = page.getByLabel('Website', { exact: true });
        const facebook = page.getByLabel('Facebook', { exact: true });
        const privacy = page.getByLabel('Make my profile public');
        await privacy.uncheck();
        assert.ok(await save.isEnabled());
        await website.fill('http://example.org/new');
        assert.ok(await save.isDisabled());
        await website.fill('https://example.org/new');
        assert.ok(await save.isEnabled());
        await facebook.fill('http://facebook.com/test');
        assert.ok(await save.isDisabled());
        await facebook.fill('https://facebook.com/test');
        await website.fill(profile.website);
        assert.ok(await save.isEnabled());
        await displayName.fill('New grower');
        await unsaved.waitFor();
        const headerImage = page.locator('[aria-label="Account menu"] img');
        await headerImage.waitFor();
        const removePhoto = async () => {
          await page.getByRole('button', { name: 'Profile photo options' }).click();
          await page.getByRole('menuitem', { name: 'Remove photo' }).click();
        };
        await removePhoto();
        const dialog = page.getByRole('alertdialog');
        const keepPhoto = dialog.getByRole('button', { name: 'Cancel' });
        await keepPhoto.and(page.locator(':focus')).waitFor();
        await keepPhoto.click();
        assert.equal(removals, 0);
        await removePhoto();
        const remove = dialog.getByRole('button', { name: 'Remove photo' });
        await remove.click();
        await dialog.getByText(/Could not remove your profile photo/).waitFor();
        assert.ok(await headerImage.isVisible());
        await remove.click();
        await dialog.waitFor({ state: 'hidden' });
        await headerImage.waitFor({ state: 'detached' });
        assert.equal(removals, 2);
        assert.equal(await displayName.inputValue(), 'New grower');
        const username = page.getByLabel('Username', { exact: true });
        app.get('/api/users/check-username/taken', (_req, res) => res.json({ available: false }));
        await username.fill('me');
        await page.getByText('Username must be between 3 and 30 characters').waitFor();
        assert.ok(await save.isDisabled());
        await username.fill('taken');
        await page.locator('button[type=submit]:disabled').filter({ hasText: 'Save Changes' }).waitFor();
        app.get('/api/users/check-username/unverified', (_req, res) =>
          res.status(500).json({ error: 'Offline' }),
        );
        await username.fill('unverified');
        await page.getByText(/Couldn’t check availability/).waitFor();
        assert.ok(await save.isEnabled());
        await username.fill('grower');
        assert.ok(await save.isEnabled());
        for (const width of [320, 1280]) {
          await page.setViewportSize({ width, height: 620 });
          await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
          // Offline and access settings sit above the independently saved profile.
          await displayName.evaluate((field: HTMLElement) => field.scrollIntoView({ block: 'center' }));
          const bounds = await save.boundingBox();
          assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 620);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        }
        await save.click();
        await page.getByText('Try saving again.').waitFor();
        assert.equal(await displayName.inputValue(), 'New grower');
        await save.click();
        const confirmation = page.getByRole('status').filter({ hasText: 'Profile saved.' });
        await confirmation.waitFor();
        assert.deepEqual(savedFields, {
          displayName: 'New grower',
          socialFacebook: 'https://facebook.com/test',
          profileIsPublic: false,
        });
        const header = await page.getByRole('banner').boundingBox();
        const notice = await confirmation.boundingBox();
        assert.ok(header && notice && notice.y >= header.y + header.height);
        await page.getByRole('button', { name: 'Dismiss notification' }).click();
        await confirmation.waitFor({ state: 'hidden' });
        assert.ok(await save.isDisabled());
        await displayName.fill('Second draft');
        await cancel.click();
        await page.getByRole('button', { name: 'Keep editing' }).click();
        let signOuts = 0;
        app.post('/api/auth/sign-out', (_req, res) => {
          signOuts++;
          session = null;
          res.json({ success: true });
        });
        const signOut = async () => {
          await page.getByRole('button', { name: 'Account menu' }).click();
          await page.getByRole('menuitem', { name: 'Sign Out' }).click();
        };
        await signOut();
        await page.getByRole('button', { name: 'Keep editing' }).click();
        assert.equal(signOuts, 0);
        assert.equal(await displayName.inputValue(), 'Second draft');
        await displayName.fill('New grower');
        assert.ok(await save.isDisabled());
        await displayName.fill('Third draft');
        await signOut();
        await page.getByRole('button', { name: 'Discard changes' }).click();
        await register.waitFor();
        assert.equal(signOuts, 1);
        session = admin;
      });

      await t.test('list settings reuse the full-page form and preserve drafts on errors', async () => {
        const settings = page.getByTitle('Edit list settings');
        const remove = page.getByRole('button', { name: 'Delete List' });
        const title = page.getByRole('textbox', { name: 'List Name' });
        await page.goto(origin + '/list/1');
        await settings.press('Enter');
        await page.waitForURL(origin + '/list/1/edit');
        await page.getByRole('heading', { name: 'Edit List' }).waitFor();
        assert.equal(await page.getByRole('dialog').count(), 0);
        assert.ok(await remove.isEnabled());
        assert.equal(await title.inputValue(), 'Collection');
        assert.ok(await title.evaluate((el: HTMLElement) => el === document.activeElement));
        assert.ok(await save.isDisabled());
        await title.fill('Discard');
        await unsaved.waitFor();
        await cancel.click();
        await page.getByRole('button', { name: 'Discard changes' }).click();
        await page.waitForURL(origin + '/list/1');
        await page.getByRole('heading', { name: /^Collection/ }).waitFor();

        const empty = {
          id: 9,
          name: 'Seedlings',
          description: 'Spring',
          color: '#3f51b5',
          isPublic: false,
          listPlants: [],
        };
        lists.push(empty);
        let updates = 0;
        app.put('/api/lists/9', (req, res) => {
          if (++updates === 1) return res.sendStatus(500);
          Object.assign(empty, req.body);
          res.json(req.body);
        });
        await page.goto(origin + '/list/9/edit');
        assert.equal(await title.inputValue(), 'Seedlings');
        assert.equal(await page.getByLabel('Description (Optional)').inputValue(), 'Spring');
        assert.equal(await page.getByTitle('Indigo').getAttribute('aria-pressed'), 'true');
        await page.setViewportSize({ width: 320, height: 850 });
        await page.emulateMedia({ colorScheme: 'dark' });
        await remove.click();
        const dialog = page.getByRole('alertdialog', { name: 'Delete list?' });
        await dialog.getByText('Seedlings', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await cancel.click();
        await page.waitForURL(origin + '/list/9');
        await settings.click();
        await title.fill('Summer');
        await title.press('Tab');
        await page.locator('textarea:focus').waitFor();
        await save.click();
        await page.getByText(/Could not save changes/).waitFor();
        assert.equal(await title.inputValue(), 'Summer');
        await save.click();
        await page.waitForURL(origin + '/list/9');
        await page.getByRole('heading', { name: /^Summer/ }).waitFor();
        let deletes = 0;
        app.delete('/api/lists/9', (_req, res) => {
          if (++deletes === 1) return res.sendStatus(500);
          res.json({ message: 'Deleted' });
        });
        await settings.click();
        const confirm = dialog.getByRole('button', { name: 'Delete', exact: true });
        await title.fill('Keep this');
        await remove.click();
        await dialog.getByText('Summer', { exact: true }).waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await title.inputValue(), 'Keep this');
        assert.equal(deletes, 0);
        await remove.click();
        await confirm.click();
        await dialog.getByRole('alert').waitFor();
        await confirm.click();
        await page.waitForURL(origin + '/collections');
        assert.equal(await page.locator('.collection-card[href="/list/9"]').count(), 0);
        assert.equal(deletes, 2);
        app.delete('/api/lists/1', (_req, res) => res.json({ message: 'Deleted' }));
        await page.goto(origin + '/list/1/edit');
        await remove.click();
        await dialog.waitFor();
        assert.match(await dialog.innerText(), /plants, notes and other lists will be kept/);
        await confirm.click();
        await page.waitForURL(origin + '/collections');
        assert.equal(await page.locator('.collection-card[href="/list/1"]').count(), 0);
        await page.goto(origin + '/list/999/edit');
        await page.getByText('List not found').waitFor();
        assert.equal(await title.count(), 0);
      });

      await t.test('Wishlist settings protect its identity and focus the description', async () => {
        lists.push({ id: 10, name: 'Wishlist', listPlants: [] });
        for (const width of [320, 1280]) {
          await page.setViewportSize({ width, height: 850 });
          await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
          await page.goto(origin + '/list/10/edit');
          const title = page.getByRole('textbox', { name: 'List Name' });
          assert.ok(await title.isDisabled());
          assert.equal(await page.getByRole('button', { name: 'Delete List' }).count(), 0);
          const description = page.getByLabel('Description (Optional)');
          await page.locator('textarea:focus').waitFor();
          await page.keyboard.type('Future');
          assert.equal(await description.inputValue(), 'Future');
          await page.keyboard.press(engine === 'webkit' ? 'Alt+Tab' : 'Tab');
          assert.ok(
            await page.getByRole('switch').evaluate((el: HTMLElement) => el === document.activeElement),
          );
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
          await cancel.click();
          await page.getByRole('button', { name: 'Discard changes' }).click();
          await page.waitForURL(origin + '/list/10');
        }
        lists.pop();
      });

      await t.test('catalog deletion requires confirmation and allows retry', async () => {
        let attempts = 0;
        app.delete('/api/plants/1', (_req, res) => res.sendStatus(++attempts === 1 ? 500 : 204));
        await page.emulateMedia({ colorScheme: 'light' });
        await page.goto(origin + '/plant/1');
        const trigger = page.getByTitle('Delete plant', { exact: true });
        const dialog = page.getByRole('alertdialog', { name: 'Delete catalog plant?' });
        await trigger.click();
        await dialog.getByText('Violet', { exact: true }).waitFor();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(attempts, 0);
        await trigger.click();
        const confirm = dialog.getByRole('button', { name: 'Delete', exact: true });
        await confirm.click();
        await dialog.getByRole('alert').waitFor();
        assert.equal(attempts, 1);
        await confirm.click();
        await page.waitForURL(origin + '/');
        assert.equal(attempts, 2);
      });

      await t.test('add plant keeps a stable height within the viewport', async () => {
        await page.goto(origin + '/list/2');
        for (const height of [850, 420]) {
          await page.setViewportSize({ width: height === 420 ? 360 : 1100, height });
          await page.getByRole('button', { name: 'Add Plants' }).click();
          const dialog = page.getByRole('dialog', { name: 'Add Plants to List' });
          const field = dialog.getByRole('textbox', { name: 'Plant Name' });
          await field.waitFor();
          const bounds = await dialog.boundingBox();
          assert.equal(Math.round(bounds.height), Math.min(600, height - 64));
          assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= height);
          await field.fill('Viol');
          await dialog.getByText('1 match').waitFor();
          assert.deepEqual(await dialog.boundingBox(), bounds);
          await field.fill('Unlisted');
          await dialog.getByText('No matches found').waitFor();
          assert.deepEqual(await dialog.boundingBox(), bounds);
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'hidden' });
        }
      });

      await t.test('list removal requires confirmation and allows retry', async () => {
        let removals = 0;
        let release!: () => void;
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        app.delete('/api/lists/2/user-plants/2', async (_req, res) => {
          await pending;
          if (++removals === 1) return res.sendStatus(500);
          lists[1].listPlants = [];
          res.sendStatus(204);
        });
        await page.goto(origin + '/list/2');
        const remove = page.getByTitle('Remove', { exact: true });
        const dialog = page.getByRole('alertdialog', { name: 'Remove plant?' });
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          await page.setViewportSize({ width: colorScheme === 'light' ? 1280 : 320, height: 600 });
          await remove.hover();
          const [icon, background] = await remove.evaluate((el: HTMLElement) => {
            const style = getComputedStyle(el);
            return [style.color, style.backgroundColor];
          });
          // The icon sits over arbitrary photos. A translucent hover fill loses contrast.
          assert.match(background, /^rgb\(/);
          assert.ok(getContrastRatio(icon, background) >= 4.5);
          await remove.press('Enter');
          await dialog.waitFor();
          assert.match(await dialog.innerText(), /Remove Violet from Favorites/);
          assert.equal(await dialog.locator('button:focus').innerText(), 'Cancel');
          const cancelInk = await dialog.locator('button:focus').evaluate(textColor);
          assert.equal(cancelInk, neutral[colorScheme]);
          const surface = await dialog.evaluate((el: HTMLElement) => getComputedStyle(el).backgroundColor);
          assert.ok(getContrastRatio(cancelInk, surface) >= 4.5);
          const destructive = dialog.getByRole('button', { name: 'Remove' });
          for (const hover of [false, true]) {
            if (hover) await destructive.hover();
            const [ink, fill] = await destructive.evaluate((el: HTMLElement) => {
              const style = getComputedStyle(el);
              return [style.color, style.backgroundColor];
            });
            assert.ok(getContrastRatio(ink, fill) >= 4.5);
            assert.equal(ink, 'rgb(255, 255, 255)');
          }
          if (colorScheme === 'light') await page.keyboard.press('Escape');
          else await dialog.getByRole('button', { name: 'Cancel' }).click();
          await dialog.waitFor({ state: 'hidden' });
          assert.equal(removals, 0);
        }
        await page
          .getByRole('link', { name: /Violet\b/ })
          .first()
          .click();
        await page.waitForURL(origin + '/plant/1');
        await manage.click();
        await membershipPicker.getByRole('checkbox', { name: 'Favorites' }).uncheck();
        await page.goBack();
        await membershipPicker.waitFor({ state: 'hidden' });
        assert.equal(removals, 0);
        await remove.click();
        const confirm = dialog.getByRole('button', { name: 'Remove' });
        await confirm.click();
        assert.ok(await confirm.isDisabled());
        await page.keyboard.press('Escape');
        assert.ok(await dialog.isVisible());
        release();
        await dialog.getByRole('alert').waitFor();
        assert.equal(removals, 1);
        await confirm.click();
        await page.getByRole('heading', { name: 'Add your first plant' }).waitFor();
        assert.equal(removals, 2);
        assert.equal(await dialog.count(), 0);
      });
    });
  },
);
