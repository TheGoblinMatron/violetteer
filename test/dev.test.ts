import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { promisify } from 'node:util';

// Run the launcher in isolated checkout stand-ins. A tiny API echoes the
// settings it saw at import time without loading Prisma or any real .env.
async function start(t: test.TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), 'violet-dev-'));
  let child: ReturnType<typeof spawn> | null = null;
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    await rm(cwd, { recursive: true, force: true });
  });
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
  const env = { PATH: process.env.PATH, NO_COLOR: '1', FRONTEND_URL: 'http://localhost:1' };
  child = spawn(process.execPath, ['scripts/dev.ts'], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let port: number | undefined;
  for await (const line of createInterface({ input: child.stdout! })) {
    if (line.startsWith('API: ')) port = Number(new URL(line.slice(5)).port);
    const url = line.match(/http:\/\/localhost:\d+/)?.[0];
    if (url && port) return { url, port, cwd, env };
  }
  throw new Error('Dev server exited before reporting its URL');
}

test('concurrent worktrees proxy to their own API and isolate auth', { timeout: 30000 }, async (t) => {
  const [a, b] = await Promise.all([start(t), start(t)]);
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
