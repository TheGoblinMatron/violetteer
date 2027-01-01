import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import worker from '../deploy/worker.ts';
import { accessGate, validateRuntime } from '../server/lib/runtime.ts';

const preview = {
  NODE_ENV: 'production',
  FRONTEND_URL: 'https://preview.example.com',
  DATABASE_URL: 'postgres://test@localhost/preview?sslmode=require',
  BETTER_AUTH_SECRET: 'a'.repeat(40),
  RESEND_API_KEY: 'fake',
  CF_ACCESS_ISSUER: 'https://example.cloudflareaccess.com',
  CF_ACCESS_AUD: 'preview',
  R2_ACCOUNT_ID: 'b'.repeat(32),
  R2_BUCKET: 'test-preview',
  R2_ACCESS_KEY_ID: 'test',
  R2_SECRET_ACCESS_KEY: 'test',
};

test('hosted API fails closed with incomplete or unsafe settings', () => {
  validateRuntime(preview);
  for (const changes of [
    { CF_ACCESS_AUD: '' },
    { R2_BUCKET: '' },
    { RESEND_API_KEY: 'REPLACE_KEY' },
    { DATABASE_URL: 'postgres://test@localhost/db' },
    { BETTER_AUTH_SECRET: 'weak' },
    { FRONTEND_URL: 'http://example.com' },
    { BETTER_AUTH_URL: 'https://other.example.com' },
    { CF_ACCESS_ISSUER: 'https://example.org' },
  ])
    assert.throws(() => validateRuntime({ ...preview, ...changes }));
});

test('only a deliberate upload pause permits omitting both R2 write keys', () => {
  const paused = {
    ...preview,
    DISABLE_UPLOADS: 'true',
    R2_ACCESS_KEY_ID: undefined,
    R2_SECRET_ACCESS_KEY: undefined,
  };
  validateRuntime(paused);
  validateRuntime({ ...preview, DISABLE_UPLOADS: 'true' });
  for (const changes of [
    { DISABLE_UPLOADS: undefined },
    { DISABLE_UPLOADS: 'false' },
    { DISABLE_UPLOADS: '1' },
    { R2_ACCESS_KEY_ID: 'partial' },
    { R2_SECRET_ACCESS_KEY: 'partial' },
    { R2_BUCKET: '' },
    { R2_ACCOUNT_ID: '' },
    { CF_ACCESS_AUD: '' },
    { RESEND_API_KEY: '' },
  ])
    assert.throws(() => validateRuntime({ ...paused, ...changes }));
});

test('direct requests and invalid Access assertions cannot enter the prototype', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const gate = accessGate(preview.CF_ACCESS_ISSUER, preview.CF_ACCESS_AUD, publicKey);
  const token = (aud: string, exp: string | number) =>
    new SignJWT({ sub: 'tester' })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(preview.CF_ACCESS_ISSUER)
      .setAudience(aud)
      .setExpirationTime(exp)
      .sign(privateKey);
  async function run(value?: string) {
    const req: Parameters<typeof gate>[0] = { get: () => value };
    let result: number | string | undefined;
    await gate(
      req,
      {
        sendStatus: (status) => {
          result = status;
        },
      },
      () => {
        result = req.tester;
      },
    );
    return result;
  }
  assert.equal(await run(undefined), 403);
  assert.equal(await run('invalid'), 403);
  assert.equal(await run(await token('other', '5m')), 403);
  assert.equal(await run(await token('preview', 1)), 403);
  assert.equal(await run(await token('preview', '5m')), 'tester');
});

test('Worker preserves API paths, form data, cookies and manual redirects', async (t) => {
  const env = { API_ORIGIN: 'https://test.ondigitalocean.app' };
  const url = preview.FRONTEND_URL + '/api/plants/2/photos/upload?x=1';
  const headers = {
    'Cf-Access-Jwt-Assertion': 'assertion',
    'X-Violetteer-Access': 'untrusted',
    'If-None-Match': 'W/"catalog"',
    'X-Catalog-Scope': 'id/false',
    'X-Forwarded-For': 'untrusted',
    cookie: 'CF_Authorization=private; __Secure-better-auth.session_token=example',
    origin: preview.FRONTEND_URL,
  };
  const downstream = new Response(null, { status: 302, headers: { location: 'https://example.org' } });
  const proxy = t.mock.method(
    globalThis,
    'fetch',
    async (target: URL, init: RequestInit & { headers: Headers }) => {
      assert.equal(target.href, env.API_ORIGIN + '/api/plants/2/photos/upload?x=1');
      assert.equal(init.headers.get('x-violetteer-access'), 'assertion');
      assert.equal(init.headers.get('cookie'), '__Secure-better-auth.session_token=example');
      assert.equal(init.headers.get('if-none-match'), 'W/"catalog"');
      assert.equal(init.headers.get('x-catalog-scope'), 'id/false');
      assert.equal(init.headers.get('origin'), preview.FRONTEND_URL);
      assert.equal(init.headers.has('x-forwarded-for'), false);
      assert.equal(init.redirect, 'manual');
      assert.equal(init.method, 'POST');
      assert.equal(await new Response(init.body).text(), 'photo');
      return downstream;
    },
  );
  assert.equal((await worker.fetch(new Request(url), env)).status, 403);
  const request = new Request(url, { headers, method: 'POST', body: 'photo' });
  assert.equal(await worker.fetch(request, env), downstream);
  assert.equal(proxy.mock.callCount(), 1);
});

test('R2 uploads stay private, use stable application paths, and allow only known key formats', async (t) => {
  Object.assign(process.env, preview);
  const storage = await import('../server/lib/spaces.ts');
  const put = t.mock.method(
    S3Client.prototype,
    'send',
    async ({ input }: { input: { Bucket: string; Body: Buffer; CacheControl: string; ACL?: string } }) => {
      assert.equal(input.Bucket, preview.R2_BUCKET);
      assert.equal(input.ACL, undefined);
      assert.equal(input.CacheControl, 'private, no-store');
      assert.equal((await sharp(input.Body).metadata()).format, 'webp');
    },
  );
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  const base = 'user-photos/2/abc-123';
  const urls = await storage.uploadImageVersions(image, base);
  assert.equal(urls.thumb, '/api/media/' + base + '-thumb.webp');
  assert.equal(await storage.uploadAvatar(image, 'Tester42'), '/api/media/avatars/Tester42.webp');
  assert.equal(put.mock.callCount(), 3);
  assert.equal(storage.validMediaKey('../secret.webp'), false);
  assert.equal(storage.validMediaKey(storage.getKeyFromUrl(urls.main)), true);
  assert.equal(storage.getKeyFromUrl('/api/mediaXavatars/example.webp'), null);
});

test('a failed R2 write waits for the other size and removes it', async (t) => {
  Object.assign(process.env, preview);
  const { uploadImageVersions } = await import('../server/lib/spaces.ts');
  const image = await sharp({ create: { width: 80, height: 60, channels: 3, background: 'blue' } })
    .png()
    .toBuffer();
  let fail = 'thumb';
  const objects = new Set<string>();
  t.mock.method(S3Client.prototype, 'send', async (command: PutObjectCommand | DeleteObjectCommand) => {
    const key = command.input.Key!;
    if (command instanceof DeleteObjectCommand) {
      assert.ok(objects.delete(key));
      return;
    }
    if (key.endsWith(fail + '.webp')) throw new Error('Write failed');
    await new Promise((resolve) => setImmediate(resolve));
    objects.add(key);
  });
  for (fail of ['thumb', 'main']) {
    await assert.rejects(uploadImageVersions(image, 'archive-photos/1/abc'), /Write failed/);
    assert.equal(objects.size, 0);
  }
});

test('primary thumbnail backfill checks bucket files and writes only in apply mode', async (t) => {
  Object.assign(process.env, preview);
  const { checkThumbnail } = await import('../server/lib/spaces.ts');
  const image = await sharp({ create: { width: 500, height: 400, channels: 3, background: 'purple' } })
    .png()
    .toBuffer();
  let writes = 0;
  t.mock.method(S3Client.prototype, 'send', async (command: { input: { Body?: Buffer } }) => {
    if (command.input.Body) {
      writes++;
      const { width, height, format } = await sharp(command.input.Body).metadata();
      assert.deepEqual([width, height, format], [300, 300, 'webp']);
    }
    return { Body: { transformToByteArray: async () => image } };
  });
  const photo = { plantId: 1, source: 'ARCHIVE', imageUrl: '/api/media/archive-photos/1/abc-main.webp' };
  assert.equal((await checkThumbnail(photo, false)).status, 'missing');
  assert.equal(writes, 0);
  const result = await checkThumbnail(photo, true);
  assert.equal(result.status, 'generated');
  assert.equal((await checkThumbnail({ ...photo, thumbnailUrl: result.url }, true)).status, 'ready');
  assert.equal(writes, 1);
});

test('Worker reads only the exact private object authorized by the API', async (t) => {
  const key = 'avatars/example.webp';
  const req = new Request(preview.FRONTEND_URL + '/api/media/' + key, {
    headers: { 'Cf-Access-Jwt-Assertion': 'assertion' },
  });
  const get = t.mock.fn(async () => ({ body: 'image' }));
  const env = { API_ORIGIN: 'https://test.ondigitalocean.app', MEDIA: { get } };
  const result = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  assert.equal((await worker.fetch(req, env)).status, 403);
  const approved = (k: string) => new Response(null, { status: 204, headers: { 'X-Violetteer-Media': k } });
  result.mock.mockImplementation(async () => approved('other'));
  assert.equal((await worker.fetch(req, env)).status, 404);
  assert.equal(get.mock.callCount(), 0);
  result.mock.mockImplementation(async () => approved(key));
  const unavailable = await worker.fetch(req, { API_ORIGIN: env.API_ORIGIN });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get('cache-control'), 'no-store');
  const photo = await worker.fetch(req, env);
  assert.equal(await photo.text(), 'image');
  assert.equal(photo.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(get.mock.calls[0].arguments, [key]);
});
