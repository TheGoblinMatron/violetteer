// Exercise the built app with a local Entra signing key. No cloud or database calls.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

test('Azure preview protects the shell, deep links and API independently of app sessions', async (t) => {
  const tenant = randomUUID(),
    client = randomUUID(),
    tester = randomUUID();
  const authority = 'https://login.microsoftonline.com/' + tenant;
  Object.assign(process.env, {
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://preview.example.invalid',
    BETTER_AUTH_URL: 'https://preview.example.invalid',
    DATABASE_URL: 'postgresql://test@127.0.0.1:1/violetteer_preview?sslmode=verify-full',
    AZURE_TENANT_ID: tenant,
    AZURE_CLIENT_ID: client,
    AZURE_TESTER_IDS: tester,
    BETTER_AUTH_SECRET: randomUUID(),
    RESEND_API_KEY: 'fixture',
    IDENTITY_ENDPOINT: 'http://127.0.0.1:1',
    IDENTITY_HEADER: 'fixture',
    AZURE_STORAGE_ACCOUNT: 'fixture',
  });
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const get = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, authority + '/discovery/v2.0/keys');
    return Response.json({ keys: [await exportJWK(publicKey)] });
  });
  const { app } = await import('../server/index.ts');
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  const token = await new SignJWT({ oid: tester })
    .setIssuer(authority + '/v2.0')
    .setAudience(client)
    .setSubject('tester')
    .setExpirationTime('5m')
    .setProtectedHeader({ alg: 'RS256' })
    .sign(privateKey);
  const headers = { 'X-MS-TOKEN-AAD-ID-TOKEN': token };
  for (const path of ['/', '/plant/1', '/sw.js', '/api/users/me']) {
    assert.equal((await get(base + path, { headers: { 'X-MS-CLIENT-PRINCIPAL-ID': tester } })).status, 403);
  }
  const navigation = { headers: { 'Sec-Fetch-Dest': 'document' } };
  const denied = await get(base + '/plant/1?token=synthetic', navigation);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('cache-control'), 'private, no-store');
  const recovery = await denied.text();
  assert.match(recovery, /href="\/\.auth\/login\/aad\?post_login_redirect_uri=%2Fplant%2F1"/);
  assert.doesNotMatch(recovery, /synthetic|<script|id="root"/);
  const deniedApi = await get(base + '/api/auth/get-session', navigation);
  assert.equal(deniedApi.status, 403);
  assert.equal(await deniedApi.text(), 'Forbidden');
  const home = await get(base + '/', { headers });
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('strict-transport-security'), 'max-age=31536000');
  const policy = home.headers.get('content-security-policy') ?? '';
  assert.match(policy, /default-src 'self';/);
  assert.match(policy, /frame-ancestors 'none';/);
  assert.match(policy, /object-src 'none';/);
  assert.equal(home.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  const html = await home.text();
  assert.match(html, /id="root"/);
  assert.equal(await (await get(base + '/plant/1', { headers })).text(), html);
  const worker = await get(base + '/sw.js', { headers });
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get('content-type') ?? '', /javascript/);
  // register('/sw.js') loads a classic script. Type annotations and module syntax must be gone.
  type Listener = (event: { waitUntil(work: Promise<void>): void }) => void;
  const events = new Map<string, Listener>();
  let activated = false;
  let interrupted = true;
  async function addAll(files: Request[]) {
    if (interrupted) throw new Error('Incomplete shell');
    const paths = files.map((file) => new URL(file.url).pathname);
    assert.ok(paths.includes('/index.html'));
    for (const [, path] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g))
      assert.ok(paths.includes(path));
    for (const file of files) {
      assert.equal(file.redirect, 'error');
      assert.equal(file.cache, 'reload');
      assert.equal(new URL(file.url).origin, base);
      const resource = await get(file.url, { headers, redirect: 'error' });
      assert.equal(resource.status, 200);
      const bytes = Buffer.from(await resource.arrayBuffer());
      assert.equal(file.integrity, 'sha256-' + createHash('sha256').update(bytes).digest('base64'));
    }
    assert.equal(activated, false);
  }
  const script = await worker.text();
  const version = script.match(/const SHELL = "(violetteer-shell-[a-f0-9]+)"/)?.[1];
  assert.ok(version && html.includes(`data-shell="${version}"`));
  new Script(script, { filename: 'sw.js' }).runInNewContext({
    self: {
      addEventListener: (name: string, listener: Listener) => events.set(name, listener),
      skipWaiting: () => {
        activated = true;
      },
    },
    caches: { open: async () => ({ addAll }) },
    Request: class extends Request {
      constructor(path: string, init: RequestInit) {
        super(new URL(path, base), init);
      }
    },
  });
  assert.deepEqual([...events.keys()], ['install', 'activate', 'message', 'fetch']);
  function install() {
    let pending: Promise<void> | undefined;
    events.get('install')!({
      waitUntil(work) {
        pending = work;
      },
    });
    assert.ok(pending);
    return pending;
  }
  await assert.rejects(install(), /Incomplete shell/);
  assert.equal(activated, false);
  interrupted = false;
  await install();
  assert.equal(activated, true);
  assert.equal((await get(base + '/api/users/me', { headers })).status, 401);
  assert.equal((await get(base + '/api/nonexistent', { headers })).status, 404);
});
