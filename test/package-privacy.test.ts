import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';
import config from '../vite.config.ts';
import { checkPackage } from '../scripts/check-package.ts';
import { privateSource } from '../server/lib/legacyGrants.ts';

function fixture(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'violet-package-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('the credential source must stay outside the app even through a symlink', async (t) => {
  const root = fixture(t);
  const link = join(root, 'outside');
  symlinkSync(resolve('public'), link, 'junction');
  assert.equal(await privateSource('power.dat'), null);
  assert.equal(await privateSource(resolve('public/violet.svg')), null);
  assert.equal(await privateSource(join(link, 'violet.svg')), null);
  assert.throws(() => checkPackage(root), /symbolic link/);
});

test('packaging rejects named, renamed and embedded lists without printing their contents', (t) => {
  const root = fixture(t);
  const sample = '2701example'.padEnd(16).repeat(3);
  const file = join(root, 'bundle.js');
  writeFileSync(file, 'ordinary asset');
  checkPackage(root);
  writeFileSync(file, JSON.stringify({ value: sample }));
  assert.throws(
    () => checkPackage(root),
    (error) => {
      assert.match(String(error), /First Class credentials/);
      assert.doesNotMatch(String(error), /example/);
      return true;
    },
  );
  writeFileSync(file, 'data:application/octet-stream;base64,' + Buffer.from(sample).toString('base64'));
  assert.throws(() => checkPackage(root), /First Class credentials/);
  writeFileSync(file, '');
  writeFileSync(join(root, 'PoWeR.DAT.bak'), 'synthetic');
  assert.throws(() => checkPackage(root), /First Class credentials/);
});

test('Vite rejects public credentials at startup and blocks files added during development', async (t) => {
  const root = fixture(t);
  const assets = join(root, 'public');
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction');
  mkdirSync(assets);
  const start = () =>
    createServer({
      ...config,
      configFile: false,
      root,
      cacheDir: join(root, 'cache'),
      optimizeDeps: { noDiscovery: true },
      server: { ...config.server, host: '127.0.0.1', port: 0 },
    });
  const server = await start();
  try {
    await server.listen();
    const url = server.resolvedUrls!.local[0];
    writeFileSync(join(assets, 'POWER.DAT'), 'synthetic');
    for (const path of ['POWER.DAT', '%50OWER.DAT?raw', 'public/POWER.DAT']) {
      const response = await fetch(new URL(path, url));
      assert.equal(response.status, 404);
      assert.doesNotMatch(await response.text(), /synthetic/);
    }
  } finally {
    await server.close();
  }
  await assert.rejects(start(), /First Class credentials/);
});
