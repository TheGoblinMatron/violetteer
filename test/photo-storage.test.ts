import assert from 'node:assert/strict';
import test from 'node:test';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';

test('Spaces deletes only managed derivatives on the configured CDN', async (t) => {
  const cdn = 'https://photos.example.invalid';
  Object.assign(process.env, {
    R2_BUCKET: '',
    DO_SPACES_BUCKET: 'fixture',
    DO_SPACES_CDN_URL: cdn,
    DO_SPACES_REGION: 'test',
    DO_SPACES_ENDPOINT: 'example.invalid',
    DO_SPACES_ACCESS_KEY: 'test',
    DO_SPACES_SECRET_KEY: 'test',
  });
  const { deletePhotoFiles } = await import('../server/lib/spaces.ts');
  const keys: string[] = [];
  t.mock.method(S3Client.prototype, 'send', async (command: DeleteObjectCommand) => {
    assert.ok(command instanceof DeleteObjectCommand);
    assert.equal(command.input.Bucket, 'fixture');
    assert.ok(command.input.Key);
    keys.push(command.input.Key);
  });
  const photo = {
    plantId: 42,
    source: 'USER',
    imageUrl: cdn + '/user-photos/42/abc-main.webp',
    thumbnailUrl: cdn + '/user-photos/42/abc-thumb.webp',
  };
  await deletePhotoFiles(photo, new Set());
  assert.deepEqual(keys, ['user-photos/42/abc-thumb.webp', 'user-photos/42/abc-main.webp']);
  keys.length = 0;
  for (const imageUrl of [
    cdn + '.other.invalid/user-photos/42/abc-main.webp',
    cdn + '/user-photos/43/abc-main.webp',
    cdn + '/archive-photos/42/abc-main.webp',
    cdn + '/user-photos/42/../../avatars/abc.webp',
    cdn + '/avatars/abc.webp',
    cdn + '/catalog/123-b-main.webp',
    '/demo-photos.local/fixture.webp',
  ]) {
    await deletePhotoFiles({ ...photo, imageUrl, thumbnailUrl: null }, new Set());
  }
  assert.deepEqual(keys, []);
  await deletePhotoFiles(
    {
      ...photo,
      source: 'AVSA_SEEDED',
      imageUrl: cdn + '/catalog/123-b-main.webp',
      thumbnailUrl: cdn + '/catalog/123-b-thumb.webp',
    },
    new Set(),
  );
  assert.deepEqual(keys, ['catalog/123-b-thumb.webp', 'catalog/123-b-main.webp']);
});
