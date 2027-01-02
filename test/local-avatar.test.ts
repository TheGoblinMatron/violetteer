import { photoLimits } from '../shared/limits.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isolatedDatabase } from './isolated-database.ts';
import process from 'node:process';
import test from 'node:test';
import sharp from 'sharp';

test('local avatar paths follow the database across worktrees', () => {
  const storage = new URL('../server/lib/media.ts', import.meta.url);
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
      AZURE_STORAGE_ACCOUNT: '',
      NODE_ENV: 'test',
      RESEND_API_KEY: '',
      BETTER_AUTH_SECRET: randomUUID(),
      BETTER_AUTH_URL: 'http://localhost:3001',
      DISABLE_UPLOADS: 'false',
    });
    const { app } = await import('../server/index.ts');
    const { auth } = await import('../server/lib/auth.ts');
    const { prisma } = await import('../server/lib/prisma.ts');
    const { localAvatarPath, localPhotoPath, measurePhoto } = await import('../server/lib/media.ts');
    assert.ok(localAvatarPath('owner').startsWith(home + '/'));
    let verified = true;
    let actor = 'owner';
    let isAdmin = false;
    let full = false;
    await prisma.user.create({
      data: {
        id: actor,
        name: actor,
        email: 'owner@example.invalid',
        emailVerified: true,
        profileIsPublic: false,
      },
    });
    t.mock.method(auth.api, 'getSession', async () =>
      actor
        ? { user: { id: actor, isAdmin, emailVerified: verified }, session: {}, catalog: { full } }
        : null,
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
      const inventory = async () => (await fetch(base + '/api/users/me/photos')).json();
      const usage = (await inventory()).usage;
      assert.equal(usage.photos, 1);
      assert.equal(await measurePhoto(photo), usage.bytes);
      assert.equal(usage.bytes, (await stat(files[0])).size + (await stat(files[1])).size);
      assert.equal((await fetch(base + urls[0])).status, 200);
      const approve = () => fetch(base + '/api/admin/photos/' + photo.id + '/approve', { method: 'POST' });
      assert.equal((await approve()).status, 403);
      assert.equal((await prisma.plant.findUniqueOrThrow({ where: { id: plant.id } })).primaryPhotoId, null);
      actor = '';
      for (const url of urls) assert.equal((await fetch(base + url)).status, 401);
      actor = 'other';
      assert.equal((await remove(photo.id)).status, 403);
      assert.equal((await inventory()).photos.length, 0);
      for (const url of urls) assert.equal((await fetch(base + url)).status, 404);
      const gallery = () => fetch(base + '/api/plants/' + plant.id + '/photos').then((res) => res.json());
      assert.deepEqual(await gallery(), []);
      isAdmin = true;
      assert.equal((await fetch(base + urls[0])).status, 200);
      const queue = async () => (await fetch(base + '/api/admin/photos/pending')).json();
      assert.equal((await queue()).photos.length, 1);
      const cover = await fetch(base + '/api/plants/' + plant.id + '/primary-photo', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoId: photo.id }),
      });
      assert.equal(cover.status, 400);
      const decisions = await Promise.all([approve(), approve()]);
      assert.deepEqual(decisions.map((d) => d.status).sort(), [200, 404]);
      assert.equal((await queue()).photos.length, 0);
      assert.equal(
        (await prisma.plant.findUniqueOrThrow({ where: { id: plant.id } })).primaryPhotoId,
        photo.id,
      );
      isAdmin = false;
      assert.equal((await gallery()).length, 1);
      for (const [index, url] of urls.entries()) {
        const image = await fetch(base + url);
        assert.equal(image.status, 200);
        assert.match(image.headers.get('cache-control') ?? '', /no-store/);
        const info = await sharp(await image.arrayBuffer()).metadata();
        assert.equal(info.format, 'webp');
        assert.equal(info.width, index ? 300 : 800);
      }
      await prisma.plantPhoto.update({ where: { id: photo.id }, data: { source: 'ARCHIVE' } });
      for (const url of urls) assert.equal((await fetch(base + url)).status, 404);
      await prisma.plantPhoto.update({ where: { id: photo.id }, data: { source: 'USER' } });
      await prisma.plant.update({ where: { id: plant.id }, data: { contributionStatus: 'pending' } });
      actor = 'owner';
      for (const url of urls) assert.equal((await fetch(base + url)).status, 404);
      assert.equal((await post()).status, 404);
      const hidden = await inventory();
      assert.equal(hidden.photos.length, 0);
      assert.deepEqual(hidden.unavailable, [{ id: photo.id, uploadedAt: photo.uploadedAt }]);
      assert.equal(hidden.usage.photos, 1);
      for (const file of files) assert.ok((await stat(file)).isFile());
      assert.equal((await remove(photo.id)).status, 200);
      for (const file of files) await assert.rejects(stat(file), { code: 'ENOENT' });
      assert.equal((await remove(photo.id)).status, 404);

      await prisma.plant.update({ where: { id: plant.id }, data: { contributionStatus: 'approved' } });
      const next = await (await post()).json();
      const shared = await prisma.plantPhoto.create({
        data: { plantId: plant.id, source: 'USER', userId: actor, imageUrl: next.thumbnailUrl },
      });
      const inventoryRun = (...args: string[]) =>
        execFileSync(process.execPath, ['server/measure-photo-storage.ts', ...args], { encoding: 'utf8' });
      assert.equal((await inventory()).usage.unmeasured, 1);
      assert.match(inventoryRun(), /updated: 0/);
      assert.equal((await inventory()).usage.unmeasured, 1);
      assert.match(inventoryRun('--apply'), /updated: 1/);
      assert.equal((await inventory()).usage.unmeasured, 0);
      assert.match(inventoryRun('--apply'), /updated: 0/);
      assert.equal((await remove(next.id)).status, 200);
      assert.equal((await fetch(base + next.thumbnailUrl)).status, 200);
      assert.equal((await remove(shared.id)).status, 200);
      await assert.rejects(stat(localPhotoPath(next.thumbnailUrl.slice('/api/media/'.length))), {
        code: 'ENOENT',
      });
    });
    await t.test('concurrent submissions stay pending and a failed transaction leaves no files', async () => {
      const { addPlantPhoto, removePlantPhoto } = await import('../server/lib/plantPhotos.ts');
      const { id: plantId } = await prisma.plant.create({ data: { name: 'Concurrent photo fixture' } });
      const image = await sharp({ create: { width: 100, height: 100, channels: 3, background: 'green' } })
        .png()
        .toBuffer();
      const input = { plantId, userId: 'owner', source: 'USER', caption: null } as const;
      const added = await Promise.all([
        addPlantPhoto(prisma, image, input),
        addPlantPhoto(prisma, image, input),
      ]);
      const plant = await prisma.plant.findUniqueOrThrow({ where: { id: plantId } });
      assert.equal(plant.primaryPhotoId, null);
      const dir = dirname(localPhotoPath('user-photos/' + plantId + '/abc-main.webp'));
      const files = await readdir(dir);
      assert.equal(files.length, 4);
      await assert.rejects(addPlantPhoto(prisma, image, { ...input, userId: 'missing-user' }), {
        code: 'P2025',
      });
      assert.deepEqual(await readdir(dir), files);
      for (const photo of added) {
        assert.ok(photo);
        await removePlantPhoto(prisma, { id: 'owner', isAdmin: false }, photo.id);
      }
      assert.deepEqual(await readdir(dir), []);
      // Four successful submissions including the two deleted above. Only one
      // of two racing uploads can take the final first-day slot.
      const race = await Promise.allSettled([
        addPlantPhoto(prisma, image, input),
        addPlantPhoto(prisma, image, input),
      ]);
      assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
      assert.ok(race.some((r) => r.status === 'rejected' && r.reason.status === 429));
      assert.equal((await readdir(dir)).length, 2);
      const saved = await prisma.plantPhoto.findFirstOrThrow({ where: { plantId } });
      await removePlantPhoto(prisma, { id: 'owner', isAdmin: false }, saved.id);
      await assert.rejects(addPlantPhoto(prisma, image, input), /first 24 hours/);
      assert.deepEqual(await readdir(dir), []);
      await prisma.user.update({
        where: { id: 'owner' },
        data: { verifiedAt: new Date(0), photoUploads: Array(25).fill(new Date()) },
      });
      await assert.rejects(addPlantPhoto(prisma, image, input), /Daily photo limit/);
      await prisma.user.update({ where: { id: 'owner' }, data: { photoUploads: [new Date(0)] } });
      const large = await prisma.plantPhoto.create({
        data: { ...input, imageUrl: 'synthetic', storedBytes: 99999999 },
      });
      await assert.rejects(addPlantPhoto(prisma, image, input), /storage limit/);
      assert.deepEqual(await readdir(dir), []);
      await prisma.plantPhoto.delete({ where: { id: large.id } });
      const rows = Array.from({ length: 499 }, (_, i) => ({
        ...input,
        imageUrl: 'fixture-' + i,
        storedBytes: 1,
      }));
      await prisma.plantPhoto.createMany({ data: rows });
      const lastSlot = await Promise.allSettled([
        addPlantPhoto(prisma, image, input),
        addPlantPhoto(prisma, image, input),
      ]);
      assert.equal(lastSlot.filter((r) => r.status === 'fulfilled').length, 1);
      assert.ok(lastSlot.some((r) => r.status === 'rejected' && r.reason.status === 422));
      assert.equal((await readdir(dir)).length, 2);
      const inventory = async () => (await fetch(base + '/api/users/me/photos')).json();
      assert.equal((await inventory()).usage.full, true);
      const grant = await prisma.catalogGrant.create({
        data: {
          userId: 'owner',
          startsAt: new Date(0),
          expiresAt: new Date(Date.now() + 60000),
          source: 'test',
          reason: 'fixture',
          grantedBy: 'fixture',
        },
      });
      assert.equal((await inventory()).usage.maxBytes, 1000000000);
      await prisma.catalogGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
      assert.equal((await inventory()).usage.full, true);
      assert.equal((await inventory()).photos.length, 500);
      await prisma.plantPhoto.delete({ where: { id: (await inventory()).photos[1].id } });
      assert.equal((await inventory()).usage.full, false);
      assert.equal((await inventory()).usage.warning, true);
    });
    await t.test('archive curation and catalog access are independent', async () => {
      const plant = await prisma.plant.create({ data: { name: 'Archive fixture' } });
      const body = new FormData();
      body.set('plantId', String(plant.id));
      body.set('photo', new Blob(['invalid'], { type: 'image/png' }), 'test.png');
      const post = () => fetch(base + '/api/admin/photos/archive', { method: 'POST', body });
      assert.equal((await post()).status, 403);
      isAdmin = true;
      assert.equal((await post()).status, 400);
      body.set('photographerName', 'Contributor');
      assert.equal((await post()).status, 400);
      body.set('attributionNote', 'Internal note');
      body.append('photographerName', 'Duplicate');
      assert.equal((await post()).status, 400);
      body.set('photographerName', 'Contributor');
      assert.equal((await post()).status, 422);
      const bytes = await sharp({ create: { width: 80, height: 60, channels: 3, background: 'purple' } })
        .png()
        .toBuffer();
      body.set('photo', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'test.png');
      for (const access of [false, true]) {
        full = access;
        const response = await post();
        assert.equal(response.status, 200);
        const photo = await response.json();
        const row = await prisma.plantPhoto.findUniqueOrThrow({ where: { id: photo.id } });
        if (full) {
          assert.equal(photo.imageUrl, row.imageUrl);
          assert.equal(photo.canDelete, true);
          assert.equal(photo.photographerName, 'Contributor');
          assert.ok(!('userId' in photo || 'attributionNote' in photo));
        } else assert.deepEqual(photo, { id: row.id });
        assert.equal((await fetch(base + row.imageUrl)).status, full ? 200 : 404);
        assert.equal((await fetch(base + '/api/photos/' + row.id, { method: 'DELETE' })).status, 200);
        assert.ok(row.thumbnailUrl);
        for (const url of [row.imageUrl, row.thumbnailUrl])
          await assert.rejects(stat(localPhotoPath(url.slice('/api/media/'.length))), { code: 'ENOENT' });
      }
      isAdmin = false;
      full = false;
    });
    await t.test('verification, upload pause, exact file boundary and shared attempt limit', async () => {
      actor = 'boundary';
      await prisma.user.create({
        data: { id: actor, email: 'boundary@example.invalid', emailVerified: true },
      });
      const plant = await prisma.plant.create({ data: { name: 'Boundary violet' } });
      const form = new FormData();
      const submit = () =>
        fetch(base + '/api/plants/' + plant.id + '/photos/upload', { method: 'POST', body: form });
      verified = false;
      assert.equal((await submit()).status, 403);
      verified = true;
      process.env.DISABLE_UPLOADS = 'true';
      assert.equal((await submit()).status, 503);
      process.env.DISABLE_UPLOADS = 'false';
      const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'red' } })
        .png()
        .toBuffer();
      const file = (size: number) =>
        new Blob([new Uint8Array(png), new Uint8Array(size - png.length)], { type: 'image/png' });
      form.set('affirmedOwnWork', 'true');
      form.set('photo', file(photoLimits.uploadBytes + 1), 'large.png');
      assert.equal((await submit()).status, 413);
      form.set('photo', file(photoLimits.uploadBytes), 'exact.png');
      assert.equal((await submit()).status, 200);
      form.set('photo', file(png.length), 'test.png');
      form.set('caption', 'a'.repeat(501));
      assert.equal((await submit()).status, 400);
      form.append('caption', 'duplicate');
      assert.equal((await submit()).status, 400);
      form.set('caption', 'a'.repeat(500));
      assert.equal((await submit()).status, 200);
      assert.equal((await fetch(base + '/api/users/me/avatar', { method: 'POST' })).status, 429);
      const account = await prisma.user.findUniqueOrThrow({ where: { id: actor } });
      assert.equal(account.photoUploads.length, 2);
    });
    actor = 'avatar-owner';
    await prisma.user.create({
      data: { id: actor, email: 'avatar@example.invalid', emailVerified: true, profileIsPublic: false },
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
    const disguised = new FormData();
    disguised.set(
      'avatar',
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'], { type: 'image/png' }),
      'invalid.png',
    );
    const postAvatar = () => fetch(endpoint, { method: 'POST', body: disguised });
    assert.equal((await postAvatar()).status, 422);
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
    actor = 'avatar-owner';
    const second = await upload('green');
    assert.notEqual(first, second);
    assert.equal((await fetch(first)).status, 404);
    assert.equal((await fetch(second)).status, 200);
    assert.equal((await postAvatar()).status, 422);
    assert.equal((await postAvatar()).status, 422);
    assert.equal((await postAvatar()).status, 429);
    assert.equal((await fetch(endpoint, { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(second)).status, 404);
    await assert.rejects(stat(localAvatarPath('avatar-owner')), { code: 'ENOENT' });
  },
);
