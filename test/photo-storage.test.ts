import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { blobs } from '../server/lib/blob.ts';

test('private Blob requests use managed identity and reject arbitrary paths', async (t) => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    AZURE_STORAGE_ACCOUNT: 'fixture',
    IDENTITY_ENDPOINT: 'http://localhost/identity',
    IDENTITY_HEADER: 'fixture',
  });
  const key = 'user-photos/42/abc-main.webp';
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL | string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    assert.equal(init.redirect, 'error');
    if (url instanceof URL) {
      assert.equal(url.searchParams.get('resource'), 'https://storage.azure.com/');
      assert.equal(headers.get('X-IDENTITY-HEADER'), 'fixture');
      return Response.json({ access_token: 'test', expires_on: '4102444800' });
    }
    assert.equal(url, 'https://fixture.blob.core.windows.net/media/' + key);
    assert.equal(headers.get('Authorization'), 'Bearer test');
    assert.equal(headers.has('X-IDENTITY-HEADER'), false);
    calls.push(init.method!);
    if (init.method === 'PUT') assert.equal(headers.get('x-ms-blob-type'), 'BlockBlob');
    if (init.method === 'DELETE')
      return new Response(null, { status: 404, headers: { 'x-ms-error-code': 'BlobNotFound' } });
    return new Response('image');
  });
  await assert.rejects(blobs.read('../etc'));
  await blobs.put(key, Buffer.from('image'));
  assert.equal((await blobs.read(key))?.toString(), 'image');
  const { deletePhotoFiles } = await import('../server/lib/media.ts');
  for (const path of [
    key,
    'user-photos/43/abc-main.webp',
    'avatars/test.webp',
    'archive-photos/42/abc-main.webp',
    'user-photos/42/../../avatars/abc.webp',
  ])
    await deletePhotoFiles(
      { plantId: 42, source: 'USER', imageUrl: '/api/media/' + path, thumbnailUrl: null },
      new Set(),
    );
  assert.deepEqual(calls, ['PUT', 'GET', 'DELETE']);
});

test('failed paired writes compensate and thumbnail repair is opt-in', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.AZURE_STORAGE_ACCOUNT = 'fixture';
  const { prepareImageVersions, uploadImageVersions, checkThumbnail } =
    await import('../server/lib/media.ts');
  const bytes = await sharp({ create: { width: 5, height: 5, channels: 3, background: 'purple' } })
    .png()
    .toBuffer();
  const removed: string[] = [];
  t.mock.method(blobs, 'remove', async (key: string) => removed.push(key));
  const put = t.mock.method(blobs, 'put', async (key: string) => {
    if (key.endsWith('abc-thumb.webp')) throw new Error('failed');
  });
  await assert.rejects(
    uploadImageVersions(await prepareImageVersions(bytes), 'user-photos/42/abc'),
    /failed/,
  );
  assert.deepEqual(removed, ['user-photos/42/abc-main.webp']);
  t.mock.method(blobs, 'exists', async () => true);
  t.mock.method(blobs, 'read', async () => bytes);
  const photo = { plantId: 42, source: 'USER', imageUrl: '/api/media/user-photos/42/abc-main.webp' };
  assert.equal((await checkThumbnail(photo, false)).status, 'missing');
  assert.equal(put.mock.callCount(), 2);
  assert.equal((await checkThumbnail(photo, true)).status, 'generated');
  assert.equal(put.mock.callCount(), 3);
});

test('optimized photos bound both axes, preserve small originals and strip metadata', async () => {
  const { prepareImageVersions, InvalidImageError } = await import('../server/lib/media.ts');
  for (const [width, height, expectedWidth, expectedHeight] of [
    [3200, 800, 1600, 400],
    [800, 3200, 400, 1600],
    [35, 35, 35, 35],
  ]) {
    const source = await sharp({ create: { width, height, channels: 3, background: 'purple' } })
      .withMetadata()
      .jpeg()
      .toBuffer();
    const { main, thumb, storedBytes } = await prepareImageVersions(source);
    assert.equal(storedBytes, main.length + thumb.length);
    for (const [image, w, h] of [
      [main, expectedWidth, expectedHeight],
      [thumb, 300, 300],
    ] as const) {
      const metadata = await sharp(image).metadata();
      assert.deepEqual(
        [metadata.format, metadata.width, metadata.height, metadata.exif],
        ['webp', w, h, undefined],
      );
    }
  }
  const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } })
    .gif()
    .toBuffer();
  await assert.rejects(prepareImageVersions(gif), InvalidImageError);
  await assert.rejects(prepareImageVersions(Buffer.from('invalid')), InvalidImageError);
});
