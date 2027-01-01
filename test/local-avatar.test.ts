import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { stat } from 'node:fs/promises';
import { isolatedDatabase } from './isolated-database.ts';
import process from 'node:process';
import test from 'node:test';
import sharp from 'sharp';

test('local avatar paths follow the database across worktrees', () => {
  const storage = new URL('../server/lib/spaces.ts', import.meta.url);
  function pathFrom(cwd: URL, database: string) {
    const script = `import { localAvatarPath } from '${storage.href}'; console.log(localAvatarPath('owner'));`;
    return execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd,
      env: { ...process.env, DATABASE_URL: database },
      encoding: 'utf8',
    }).trim();
  }
  const here = new URL('.', import.meta.url);
  const other = new URL('../server/', import.meta.url);
  const path = pathFrom(here, 'postgresql://alice@localhost/demo');
  assert.equal(pathFrom(other, 'postgresql://bob@localhost:5432/demo?schema=public'), path);
  assert.notEqual(pathFrom(other, 'postgresql://localhost/demo?schema=isolated'), path);
  assert.notEqual(pathFrom(other, 'postgresql://localhost/other'), path);
});

test(
  'local avatar uploads without a bucket stay private and can be replaced and removed',
  { skip: process.env.CATALOG_ROUTE_TESTS !== '1' },
  async (t) => {
    const home = isolatedDatabase(t);
    Object.assign(process.env, {
      HOME: home,
      NODE_ENV: 'test',
      RESEND_API_KEY: '',
      BETTER_AUTH_SECRET: randomUUID(),
      BETTER_AUTH_URL: 'http://localhost:3001',
      DO_SPACES_BUCKET: '',
      R2_BUCKET: '',
      DISABLE_UPLOADS: 'false',
    });
    const { app } = await import('../server/index.ts');
    const { auth } = await import('../server/lib/auth.ts');
    const { prisma } = await import('../server/lib/prisma.ts');
    const { localAvatarPath, localPhotoPath } = await import('../server/lib/spaces.ts');
    assert.ok(localAvatarPath('owner').startsWith(home + '/'));
    let actor = 'owner';
    await prisma.user.create({
      data: { id: actor, name: actor, email: 'owner@example.invalid', profileIsPublic: false },
    });
    t.mock.method(auth.api, 'getSession', async () =>
      actor ? { user: { id: actor }, session: {}, catalog: { full: false } } : null,
    );
    const server = app.listen(0, '127.0.0.1');
    t.after(async () => {
      server.close();
      await prisma.$disconnect();
    });
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    await t.test('local catalog photos enforce consent, publication and access on both sizes', async () => {
      const plant = await prisma.plant.create({ data: { name: 'Test violet' } });
      const endpoint = base + `/api/plants/${plant.id}/photos/upload`;
      const bytes = await sharp({ create: { width: 800, height: 600, channels: 3, background: 'purple' } })
        .png()
        .toBuffer();
      const body = new FormData();
      body.append('photo', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'test.png');
      const post = () => fetch(endpoint, { method: 'POST', body });
      assert.equal((await post()).status, 400);
      body.append('affirmedOwnWork', 'true');
      const response = await post();
      assert.equal(response.status, 200);
      const photo = await response.json();
      const urls: string[] = [photo.imageUrl, photo.thumbnailUrl];
      const files = urls.map((url) => localPhotoPath(url.slice('/api/media/'.length)));
      const remove = (id: number) => fetch(base + '/api/photos/' + id, { method: 'DELETE' });
      actor = '';
      for (const url of urls) assert.equal((await fetch(base + url)).status, 401);
      actor = 'other';
      assert.equal((await remove(photo.id)).status, 403);
      for (const [index, url] of urls.entries()) {
        const image = await fetch(base + url);
        assert.equal(image.status, 200);
        assert.match(image.headers.get('cache-control') ?? '', /no-store/);
        const info = await sharp(await image.arrayBuffer()).metadata();
        assert.equal(info.format, 'webp');
        assert.equal(info.width, index ? 300 : 1024);
      }
      await prisma.plantPhoto.update({ where: { id: photo.id }, data: { source: 'ARCHIVE' } });
      for (const url of urls) assert.equal((await fetch(base + url)).status, 404);
      await prisma.plantPhoto.update({ where: { id: photo.id }, data: { source: 'USER' } });
      await prisma.plant.update({ where: { id: plant.id }, data: { contributionStatus: 'pending' } });
      actor = 'owner';
      for (const url of urls) assert.equal((await fetch(base + url)).status, 404);
      assert.equal((await post()).status, 404);
      for (const file of files) assert.ok((await stat(file)).isFile());
      assert.equal((await remove(photo.id)).status, 200);
      for (const file of files) await assert.rejects(stat(file), { code: 'ENOENT' });
      assert.equal((await remove(photo.id)).status, 404);

      await prisma.plant.update({ where: { id: plant.id }, data: { contributionStatus: 'approved' } });
      const next = await (await post()).json();
      const shared = await prisma.plantPhoto.create({
        data: { plantId: plant.id, source: 'USER', userId: actor, imageUrl: next.thumbnailUrl },
      });
      assert.equal((await remove(next.id)).status, 200);
      assert.equal((await fetch(base + next.thumbnailUrl)).status, 200);
      assert.equal((await remove(shared.id)).status, 200);
      await assert.rejects(stat(localPhotoPath(next.thumbnailUrl.slice('/api/media/'.length))), {
        code: 'ENOENT',
      });
    });
    const endpoint = base + '/api/users/me/avatar';
    async function upload(background: string) {
      const bytes = await sharp({ create: { width: 80, height: 60, channels: 3, background } })
        .png()
        .toBuffer();
      const body = new FormData();
      body.append('avatar', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'test.png');
      const response = await fetch(endpoint, { method: 'POST', body });
      assert.equal(response.status, 200);
      return base + (await response.json()).image;
    }
    const first = await upload('purple');
    const photo = await fetch(first);
    assert.equal(photo.status, 200);
    assert.match(photo.headers.get('cache-control') ?? '', /no-store/);
    const { format, width, height } = await sharp(await photo.arrayBuffer()).metadata();
    assert.deepEqual([format, width, height], ['webp', 200, 200]);
    actor = '';
    assert.equal((await fetch(first)).status, 401);
    actor = 'other';
    assert.equal((await fetch(first)).status, 404);
    actor = 'owner';
    const second = await upload('green');
    assert.notEqual(first, second);
    assert.equal((await fetch(first)).status, 404);
    assert.equal((await fetch(second)).status, 200);
    assert.equal((await fetch(endpoint, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(second)).status, 404);
    await assert.rejects(stat(localAvatarPath('owner')), { code: 'ENOENT' });
  },
);
