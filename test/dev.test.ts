import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { promisify } from 'node:util';

// Run the launcher in isolated checkout stand-ins. A tiny API echoes the
// settings it saw at import time without loading Prisma or any real .env.
async function checkout(t: test.TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), 'violet-dev-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, '.git'), 'gitdir: fake-linked-worktree');
  await mkdir(join(cwd, 'scripts'));
  await mkdir(join(cwd, 'server'));
  await mkdir(join(cwd, 'node_modules'));
  await symlink(resolve('node_modules/vite'), join(cwd, 'node_modules/vite'), 'junction');
  await copyFile('scripts/dev.ts', join(cwd, 'scripts/dev.ts'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(
    join(cwd, 'vite.config.ts'),
    `
    export default { server: { proxy: { '/api': 'http://127.0.0.1:1' } },
      optimizeDeps: { noDiscovery: true } };
  `,
  );
  await writeFile(
    join(cwd, 'server/index.ts'),
    `
    const { FRONTEND_URL, BETTER_AUTH_URL, DEV_COOKIE_PREFIX } = process.env;
    export function app(req, res) {
      res.end(JSON.stringify([FRONTEND_URL, BETTER_AUTH_URL, DEV_COOKIE_PREFIX, req.socket.localPort]));
    }
  `,
  );
  return cwd;
}

async function start(t: test.TestContext, cwd: string, ...args: string[]) {
  const env = { PATH: process.env.PATH, NO_COLOR: '1', FRONTEND_URL: 'http://localhost:1' };
  const child = spawn(process.execPath, ['scripts/dev.ts', ...args], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
  }
  t.after(stop);
  let port: number | undefined;
  for await (const line of createInterface({ input: child.stdout! })) {
    if (line.startsWith('API: ')) port = Number(new URL(line.slice(5)).port);
    const url = line.match(/http:\/\/localhost:\d+/)?.[0];
    if (url && port) return { url, port, cwd, env, stop };
  }
  throw new Error('Dev server exited before reporting its URL');
}

test('concurrent worktrees proxy to their own API and isolate auth', { timeout: 30000 }, async (t) => {
  const [a, b] = await Promise.all([start(t, await checkout(t)), start(t, await checkout(t))]);
  assert.notEqual(a.url, b.url);
  assert.notEqual(a.port, b.port);
  const prefixes = new Set<string>();
  for (const { url, port } of [a, b]) {
    const response = await fetch(url + '/api/check');
    const [frontend, auth, prefix, actualPort]: [string, string, string, number] = await response.json();
    assert.deepEqual([frontend, auth, actualPort], [url, url, port]);
    assert.ok(prefix);
    prefixes.add(prefix);
  }
  assert.equal(prefixes.size, 2);
  const run = (...args: string[]) =>
    promisify(execFile)(process.execPath, ['scripts/dev.ts', ...args], {
      cwd: a.cwd,
      env: a.env,
      timeout: 5000,
    });
  await assert.rejects(run('--port', 'invalid'), /--port must be/);
  await assert.rejects(run('--strictPort', '--port', new URL(a.url).port), /already in use/);
  assert.equal((await fetch(a.url + '/api/check')).status, 200);
});

test(
  'worktrees remember a free port through restarts and recover from a collision',
  { timeout: 30000 },
  async (t) => {
    const cwd = await checkout(t);
    const file = join(cwd, '.dev-port.local');
    const first = await start(t, cwd);
    const port = new URL(first.url).port;
    assert.ok(Number(port) >= 12000 && Number(port) < 30000);
    assert.equal((await readFile(file, 'utf8')).trim(), port);
    await first.stop();
    const restarted = await start(t, cwd);
    assert.equal(restarted.url, first.url);
    await restarted.stop();

    const other = await start(t, await checkout(t), '--port', port, '--strictPort');
    assert.equal(other.url, first.url);
    const fallback = await start(t, cwd);
    assert.notEqual(fallback.url, first.url);
    assert.equal((await readFile(file, 'utf8')).trim(), new URL(fallback.url).port);
    await other.stop();
    await fallback.stop();

    const override = await start(t, cwd, '--port', port, '--strictPort');
    assert.equal(override.url, first.url);
    await override.stop();
    assert.equal((await start(t, cwd)).url, fallback.url);
  },
);
