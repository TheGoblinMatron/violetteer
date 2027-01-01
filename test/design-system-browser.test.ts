import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { getContrastRatio } from '@mui/material/styles';
import express from 'express';

// Like the offline lifecycle suite, use an existing browser installation.
const engine = process.env.DESIGN_BROWSER;
test(
  'home actions retain contrast and navigate to the correct account page across theme changes',
  { skip: !engine },
  async (t) => {
    assert.ok(engine && ['chromium', 'firefox', 'webkit'].includes(engine));
    const playwright = createRequire(import.meta.url)('playwright-core');
    const browser = await playwright[engine].launch();
    t.after(() => browser.close());
    const app = express();
    app.get('/api/auth/get-session', (_req, res) => res.json(null));
    app.use(express.static('dist', { dotfiles: 'allow' }));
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
    await page.goto(`http://127.0.0.1:${address.port}/?q=violet`);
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
          await page.getByLabel('Email', { exact: true }).waitFor();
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
  },
);
