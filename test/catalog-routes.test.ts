import { rateLimits } from '../shared/limits.ts';
import type { Datasets } from '../shared/offline.ts';
import type {
  Photo,
  PublicProfile,
  PlantDetail,
  PlantList,
  UserPlant,
  ReviewItem,
  Pagination,
} from '../shared/api.ts';
import type { CultivarNames } from '../shared/cultivarNames.ts';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { isolatedDatabase } from './isolated-database.ts';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';

import { hashPassword } from 'better-auth/crypto';
import sharp from 'sharp';
import { blobs } from '../server/lib/blob.ts';
import { catalogAccess } from '../server/lib/auth-helpers.ts';
import { sessionDeadline } from '../src/lib/catalog-session.ts';
import { catalogSelect } from '../server/lib/catalog.ts';

type Page = Pagination & { plants: PlantDetail[] };
type Session = { catalog: { full: boolean }; session: { id: string } };

const identity = { id: 1, name: 'Test Violet', regNum: '123' };

test('the first session or grant deadline retains millisecond precision', () => {
  const session = { expiresAt: '2030-01-01T00:00:00.922Z' };
  const catalog = { expiresAt: new Date('2030-01-01T00:00:00.631Z') };
  assert.equal(sessionDeadline({ session, catalog }), catalog.expiresAt.getTime());
  assert.equal(sessionDeadline({ session }), Date.parse(session.expiresAt));
  assert.equal(sessionDeadline(null), Infinity);
});

test('free catalog selects are identical for summary and detail', () => {
  for (const detail of [false, true]) {
    assert.deepEqual(catalogSelect(false, detail), { id: true, name: true, regNum: true });
  }
});

test('grant lookup uses only the account and an active, unrevoked time window', async () => {
  const now = new Date();
  const prisma: Parameters<typeof catalogAccess>[0] = {
    catalogGrant: {
      findFirst({ where }) {
        assert.deepEqual(where, {
          userId: 'grower',
          startsAt: { lte: now },
          expiresAt: { gt: now },
          revokedAt: null,
        });
        return null;
      },
    },
  };
  assert.deepEqual(await catalogAccess(prisma, undefined, now), { full: false, expiresAt: null });
  assert.deepEqual(await catalogAccess(prisma, 'grower', now), { full: false, expiresAt: null });
});

test('catalog HTTP boundary', { skip: process.env.CATALOG_ROUTE_TESTS !== '1' }, async (t) => {
  const directory = isolatedDatabase(t);
  process.env.FIRST_CLASS_POWER_FILE = join(directory, 'synthetic.dat');
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  Object.assign(process.env, {
    BETTER_AUTH_SECRET: randomUUID(),
    BETTER_AUTH_URL: origin,
    FRONTEND_URL: origin,
    RESEND_API_KEY: '',
    NODE_ENV: 'test',
    AZURE_STORAGE_ACCOUNT: 'fixture',
    DISABLE_UPLOADS: 'false',
  });
  const { prisma: db } = await import('../server/lib/prisma.ts');
  const { app } = await import('../server/index.ts');
  server.on('request', app);
  t.after(async () => {
    await db.$disconnect();
  });
  const base = origin + '/api';
  const password = randomUUID();
  const hash = await hashPassword(password);
  const cookies: Record<string, string> = {};
  for (const id of ['free', 'paid', 'expired', 'admin', 'claimant']) {
    const email = `${id}@example.invalid`;
    await db.user.create({
      data: {
        id,
        email,
        name: id,
        emailVerified: true,
        isAdmin: id === 'admin',
        isAvsaMember: id === 'admin',
        accounts: { create: { id, accountId: id, providerId: 'credential', password: hash } },
      },
    });
    const response = await fetch(base + '/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', origin: process.env.FRONTEND_URL! },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 200);
    cookies[id] = response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
  }
  async function request<T = unknown>(
    actor: string | null,
    path: string,
    status = 200,
    method = 'GET',
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<T> {
    const response = await fetch(base + path, {
      method,
      headers: { cookie: cookies[actor ?? ''] || '', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, `${actor} ${method} ${path} returned ${response.status}`);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    return response.json();
  }
  const past = new Date(Date.now() - 60000);
  const future = new Date(Date.now() + 60000);
  const grant = { startsAt: past, expiresAt: future, grantedBy: 'test', source: 'test', reason: 'fixture' };
  await db.catalogGrant.createMany({
    data: [
      { ...grant, userId: 'paid' },
      { ...grant, userId: 'expired', expiresAt: new Date() },
      { ...grant, userId: 'free', startsAt: future, expiresAt: new Date(+future + 1000) },
      { ...grant, userId: 'admin', revokedAt: past },
    ],
  });
  await db.plant.create({
    data: {
      name: identity.name,
      regNum: identity.regNum,
      alias: 'Label',
      engTrans: 'Translation',
      hybridizer: 'Restricted',
      description: 'Restricted description',
      recNum: 567,
    },
  });
  await db.plant.createMany({
    data: [
      { name: 'Hidden', contributionStatus: 'pending' },
      { name: 'Rejected', contributionStatus: 'rejected' },
      { name: 'Unregistered', contributionStatus: 'approved' },
    ],
  });
  for (const source of ['AVSA_SEEDED', 'ARCHIVE', 'USER', 'UNKNOWN']) {
    await db.plantPhoto.create({
      data: {
        plantId: 1,
        source,
        userId: source === 'USER' ? 'expired' : null,
        imageUrl: source + '-main',
        thumbnailUrl: source + '-thumb',
        attributionNote: 'Internal',
      },
    });
  }
  await db.plant.update({ where: { id: 1 }, data: { primaryPhotoId: 1 } });

  await t.test('uploads require verified accounts and constrained text', async () => {
    await request('free', '/users/me', 400, 'PUT', { bio: 'x'.repeat(2001) });
    await request('free', '/users/me', 400, 'PUT', { bio: { set: 'x'.repeat(2001) } });
    assert.equal(
      (await fetch(base + '/admin/photos/pending', { headers: { cookie: cookies.free } })).status,
      403,
    );
    await request('free', '/users/me/photos', 200);
    await request(null, '/users/me/photos', 401);
  });

  await t.test('only the owner can read a private avatar until deletion', async (t) => {
    const objects = new Map<string, Buffer>();
    t.mock.method(blobs, 'put', async (key: string, body: Buffer) => objects.set(key, body));
    t.mock.method(blobs, 'remove', async (key: string) => objects.delete(key));
    const get = t.mock.method(blobs, 'read', async (key: string) => objects.get(key));
    function viaApi(actor: string, path: string, method = 'GET', body?: BodyInit) {
      return fetch(origin + path, { method, body, headers: { cookie: cookies[actor] || '' } });
    }
    await db.user.update({ where: { id: 'free' }, data: { profileIsPublic: false } });
    const image = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'purple' } })
      .png()
      .toBuffer();
    const form = new FormData();
    form.append('avatar', new Blob([new Uint8Array(image)], { type: 'image/png' }), 'test.png');
    const endpoint = '/api/users/me/avatar';
    const upload = await viaApi('free', endpoint, 'POST', form);
    assert.equal(upload.status, 200);
    const path = (await upload.json()).image;
    assert.equal(path, '/api/media/avatars/free.webp');
    assert.equal((await viaApi('visitor', path)).status, 401);
    assert.equal((await viaApi('paid', path)).status, 404);
    assert.equal(get.mock.callCount(), 0);
    const photo = await viaApi('free', path);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('cache-control'), 'private, no-store');
    const { format, width, height } = await sharp(await photo.arrayBuffer()).metadata();
    assert.deepEqual([format, width, height], ['webp', 200, 200]);
    assert.equal((await viaApi('free', endpoint, 'DELETE')).status, 200);
    assert.equal(objects.size, 0);
    assert.equal((await viaApi('free', path)).status, 404);
    assert.equal(get.mock.callCount(), 1);
  });

  await t.test(
    'offline snapshots check permissions before validators and track publication changes',
    async () => {
      await request(null, '/v1/sync/catalog', 401);
      await request('free', '/v1/sync/photos', 403);
      const get = (actor: string, tag = '') =>
        fetch(base + '/v1/sync/catalog', {
          headers: { cookie: cookies[actor], 'If-None-Match': tag },
        });
      const paid = await get('paid');
      const tag = paid.headers.get('etag');
      assert.ok(tag);
      const data = await paid.json();
      assert.equal(data.items.length, 2);
      assert.equal(data.items[0].hybridizer, 'Restricted');
      assert.equal((await get('paid', tag)).status, 304);
      const free = await get('free', tag);
      assert.equal(free.status, 200);
      const row = (await free.json()).items[0];
      assert.ok(row.searchKeys.includes('label') && row.searchKeys.includes('translation'));
      for (const key of ['alias', 'engTrans', 'description', 'primaryPhoto', 'recNum'])
        assert.ok(!(key in row));
      const photos = await request<Datasets['photos']>('paid', '/v1/sync/photos');
      assert.equal(photos.items.length, 1);
      assert.equal(photos.items[0].cultivar, row.publicId);
      assert.ok(!('imageUrl' in photos.items[0]));
      const first = photos.items[0];
      const where = { publicId: first.publicId };
      await db.plantPhoto.update({ where, data: { thumbnailUrl: '/replacement.webp' } });
      const changed = await request<Datasets['photos']>('paid', '/v1/sync/photos');
      assert.notEqual(changed.items[0].version, first.version);
      assert.equal((await get('paid', tag)).status, 304);
      await db.plantPhoto.update({ where, data: { thumbnailUrl: 'AVSA_SEEDED-main' } });
      const missing = await request<Datasets['photos']>('paid', '/v1/sync/photos');
      assert.equal(missing.items[0].thumbnailUrl, null);
      assert.ok(!JSON.stringify(missing).includes('AVSA_SEEDED-main'));
      await db.plantPhoto.update({ where, data: { thumbnailUrl: first.thumbnailUrl } });
      await db.plant.update({ where: { id: 4 }, data: { contributionStatus: 'pending' } });
      assert.equal((await (await get('paid', tag)).json()).items.length, 1);
      await db.plant.update({ where: { id: 4 }, data: { contributionStatus: 'approved' } });
    },
  );

  await t.test('private image reads enforce the current account grant for both sizes', async (t) => {
    const read = t.mock.method(blobs, 'read', async (key: string) => Buffer.from(key));
    const baseKey = 'archive-photos/1/abc';
    const imageUrl = '/api/media/' + baseKey + '-main.webp';
    const thumbnailUrl = '/api/media/' + baseKey + '-thumb.webp';
    const photo = await db.plantPhoto.create({
      data: { source: 'ARCHIVE', plantId: 1, imageUrl, thumbnailUrl },
    });
    for (const path of [imageUrl, thumbnailUrl]) {
      const url = new URL(path, base);
      for (const actor of ['free', 'expired', 'admin', 'paid']) {
        const response = await fetch(url, { headers: { cookie: cookies[actor] } });
        assert.equal(response.status, actor === 'paid' ? 200 : 404);
        if (actor === 'paid') assert.equal(await response.text(), path.slice('/api/media/'.length));
      }
    }
    assert.equal(read.mock.callCount(), 2);
    await db.plantPhoto.delete({ where: { id: photo.id } });
  });

  await t.test('visitor cannot browse, enumerate, or use mutations as a read', async () => {
    for (const path of [
      '/plants',
      '/plants/all',
      '/plants/1',
      '/plants/1/photos',
      '/plants/1/reviews',
      '/tags',
      '/lists',
      '/user-plants',
    ]) {
      await request(null, path, 401);
    }
    await request(null, '/plants/1', 401, 'PUT', {});
    await request(null, '/plants/1/contribute', 401, 'POST', {});
  });

  for (const actor of ['free', 'expired', 'admin']) {
    await t.test(`${actor} sees only identity and community contributions`, async () => {
      const result = await request<Page>(actor, '/plants?search=label,translation');
      assert.deepEqual(result.plants, [identity]);
      assert.deepEqual(await request<PlantDetail[]>(actor, '/plants/all'), [
        identity,
        { id: 4, name: 'Unregistered', regNum: null },
      ]);
      assert.deepEqual(await request(actor, '/plants/1'), identity);
      await request(actor, '/plants?tags=pink', 403);
      await request(actor, '/plants?hasPhotos=true', 403);
      await request(actor, '/tags', 403);
      const photos = await request<Photo[]>(actor, '/plants/1/photos');
      assert.deepEqual(
        photos.map((p) => p.imageUrl),
        ['USER-main'],
      );
      assert.equal(photos[0].canDelete, actor === 'expired' || actor === 'admin');
      assert.ok(!('userId' in photos[0]) && !('attributionNote' in photos[0]));
    });
  }

  await t.test('two new accounts can save settings without choosing a username', async () => {
    for (const actor of ['free', 'claimant']) {
      const saved = await request<{ username: string | null }>(actor, '/users/me', 200, 'PUT', {
        username: '',
      });
      assert.equal(saved.username, null);
    }
    for (const body of [{ username: ['invalid'] }, { showEmail: 'false' }, { bio: { set: 'invalid' } }, []]) {
      const invalid = await request<{ error: string }>('free', '/users/me', 400, 'PUT', body);
      assert.doesNotMatch(invalid.error, /Prisma|node_modules/i);
    }
    const username = 'sharedname';
    const results = await Promise.all(
      ['free', 'claimant'].map((actor) =>
        fetch(base + '/users/me', {
          method: 'PUT',
          headers: { cookie: cookies[actor], 'Content-Type': 'application/json' },
          body: JSON.stringify({ username }),
        }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    assert.deepEqual(await results.find((r) => r.status === 400)!.json(), {
      error: 'Username already taken',
    });
    for (const actor of ['free', 'claimant']) await request(actor, '/users/me', 200, 'PUT', { username: '' });
  });

  await t.test('profile writes, membership and client claims cannot grant access', async () => {
    await request('free', '/users/me', 200, 'PUT', {
      isAvsaMember: true,
      isAdmin: true,
      catalogGrants: { create: grant },
    });
    assert.deepEqual(await request('free', '/plants/1?fullCatalog=true'), identity);
    await request('free', '/plants/1', 403, 'PUT', {});
    await request('free', '/plants/1/photos', 410, 'POST', { imageUrl: 'AVSA_SEEDED-main' });
    const review = await request<{ id: number }>('free', '/plants/1/reviews', 200, 'POST', {
      content: 'Grower review',
    });
    await request('paid', '/reviews/' + review.id, 404, 'PUT', { content: 'Other account' });
    assert.deepEqual(await request('paid', '/plants/1/reviews'), [review]);
  });

  await t.test(
    'paid reads include descriptions and credited photos, never moderation or legacy data',
    async () => {
      const detail = await request<PlantDetail>('paid', '/plants/1');
      assert.equal(detail.description, 'Restricted description');
      assert.equal(detail.hybridizer, 'Restricted');
      assert.equal(detail.primaryPhoto?.thumbnailUrl, 'AVSA_SEEDED-thumb');
      assert.ok(!('recNum' in detail));
      assert.deepEqual(detail.photos?.map((p) => p.source).sort(), ['ARCHIVE', 'AVSA_SEEDED', 'USER']);
      assert.deepEqual(await request('paid', '/plants/1/photos'), detail.photos);
      assert.ok(detail.photos?.every((photo) => !('userId' in photo) && photo.canDelete === false));
      assert.equal((await request<PlantDetail[]>('paid', '/plants/all'))[0].description, detail.description);
      assert.equal((await request<Page>('paid', '/plants?hasPhotos=true')).total, 1);
      await request('paid', '/plants/2', 404);
      await request('paid', '/plants/3', 404);
      await request('paid', '/user-plants', 404, 'POST', { catalogPlantId: 2 });
      await request('paid', '/plants/1', 403, 'PUT', {});
      assert.deepEqual(await request('admin', '/plants/1', 200, 'PUT', {}), identity);
    },
  );

  await t.test(
    'only the uploader or an admin can remove a community photo, and only admins can remove archive photos',
    async (t) => {
      const plant = await db.plant.create({ data: { name: 'Photo deletion fixture' } });
      const deleted: string[] = [];
      let failMain = true;
      t.mock.method(blobs, 'remove', async (key: string) => {
        if (key.endsWith('-main.webp') && failMain) {
          failMain = false;
          throw new Error('Simulated storage outage');
        }
        if (deleted.includes(key)) return;
        deleted.push(key);
      });
      for (const source of ['USER', 'ARCHIVE']) {
        const prefix = source.toLowerCase() + '-photos/' + plant.id;
        const main = prefix + '/a1-main.webp';
        const thumb = prefix + '/b2-thumb.webp';
        deleted.length = 0;
        const photo = await db.plantPhoto.create({
          data: {
            plantId: plant.id,
            source,
            userId: 'paid',
            imageUrl: '/api/media/' + main,
            thumbnailUrl: '/api/media/' + thumb,
          },
        });
        await db.plant.update({ where: { id: plant.id }, data: { primaryPhotoId: photo.id } });
        const detail = await request<PlantDetail>('paid', '/plants/' + plant.id);
        assert.equal(detail.photos?.[0].canDelete, source === 'USER');
        assert.ok(!('userId' in detail.photos![0]));
        const path = '/photos/' + photo.id;
        await request(null, path, 401, 'DELETE');
        await request('free', path, 403, 'DELETE');
        if (source === 'ARCHIVE') await request('paid', path, 403, 'DELETE');
        assert.equal(deleted.length, 0);
        if (source === 'USER') {
          await request('paid', path, 500, 'DELETE');
          assert.deepEqual([...deleted], [thumb]);
          assert.ok(await db.plantPhoto.findUnique({ where: { id: photo.id } }));
        }
        await request(source === 'USER' ? 'paid' : 'admin', path, 200, 'DELETE');
        assert.deepEqual([...deleted], [thumb, main]);
        const updated = await request<PlantDetail>('paid', '/plants/' + plant.id);
        assert.equal(updated.primaryPhoto, null);
        assert.deepEqual(updated.photos, []);
      }
      await db.plant.delete({ where: { id: plant.id } });
    },
  );

  await t.test('admin reviews preserve the listing and respect account access', async () => {
    const source = await db.plant.create({
      data: {
        name: 'ЕК-Белыи Танец',
        alias: 'EK-Belyi Tanets',
        recNum: 16809,
        regNum: '10170',
        engTrans: 'Possibly: White Dance',
      },
    });
    const { id, regNum } = source;
    const identityOnly = { id, name: source.alias, regNum };
    const queue = '/admin/name-reviews';
    const path = queue + '/' + id + '/cyrillic';
    await request(null, queue, 401);
    await request('paid', queue, 403);
    const [spelling, translation] = await request<ReviewItem[]>('admin', queue);
    assert.equal(spelling.listing, identityOnly.name);
    assert.equal(translation.kind, 'english');
    const body = { source: spelling.source, revision: 0, value: 'ЕК-Белый Танец' };
    await request('free', path, 403, 'POST', body);
    await request('admin', path, 201, 'POST', body);
    await request('admin', path, 409, 'POST', body);
    assert.deepEqual(await db.plant.findUnique({ where: { id } }), source);
    for (const query of [source.name, body.value, 'White Dance']) {
      const page = await request<Page>('free', '/plants?search=' + encodeURIComponent(query));
      assert.deepEqual(page.plants, [identityOnly]);
    }
    assert.deepEqual(await request('admin', '/plants/' + id), identityOnly);
    const paid = await request<PlantDetail & { names: CultivarNames }>('paid', '/plants/' + id);
    assert.equal(paid.names.additional[0].text, body.value);
    assert.ok(paid.names.additional[0].reviewed);
    assert.ok(paid.names.additional[1].suggested);
    assert.ok(!('recNum' in paid || 'nameReviews' in paid));
    await request('admin', '/plants/' + id, 409, 'PUT', { name: 'Other' });
    await db.plant.update({ where: { id }, data: { contributionStatus: 'pending' } });
    assert.deepEqual(await request('admin', queue), []);
    await request('admin', path, 404, 'POST', body);
    assert.equal((await request<Page>('free', '/plants?search=Tanets')).total, 0);
  });

  await t.test('provisional access belongs to the signed-in grower and cannot be restarted', async () => {
    const path = '/v1/me/first-class';
    const claim = { password: '  Sample  ' };
    const fixture = process.env.FIRST_CLASS_POWER_FILE!;
    const month = new Date().toISOString().slice(2, 7).replace('-', '');
    await request(null, path, 401, 'POST', claim);
    await request('claimant', path, 503, 'POST', claim);
    writeFileSync(fixture, month + 'sample'.padEnd(12) + month + 'second'.padEnd(12));
    await request('claimant', path, 400, 'POST', { ...claim, userId: 'admin' });
    await request('claimant', path, 400, 'POST', { password: 'wrong' });
    assert.deepEqual(await request('claimant', '/plants/1'), identity);

    const redeem = () =>
      fetch(base + path, {
        method: 'POST',
        headers: { cookie: cookies.claimant, 'Content-Type': 'application/json' },
        body: JSON.stringify(claim),
      });
    const responses = await Promise.all([redeem(), redeem()]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 422]);
    const rows = await db.catalogGrant.findMany({ where: { source: 'first-class-provisional' } });
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.userId, 'claimant');
    assert.equal(row.expiresAt.getUTCFullYear(), row.startsAt.getUTCFullYear() + 1);
    assert.deepEqual(await responses.find((r) => r.status === 201)!.json(), {
      expiresAt: row.expiresAt.toISOString(),
    });
    assert.doesNotMatch(JSON.stringify(row), /sample/i);
    assert.equal((await request<PlantDetail>('claimant', '/plants/1')).hybridizer, 'Restricted');
    assert.deepEqual(await request('expired', '/plants/1'), identity);
    await request('claimant', '/plants/1', 403, 'PUT', {});
    await request('expired', path, 201, 'POST', claim);
    await db.catalogGrant.updateMany({ where: { source: row.source }, data: { revokedAt: new Date() } });
    await request('claimant', path, 422, 'POST', { password: 'second' });
    assert.deepEqual(await request('claimant', '/plants/1'), identity);
    // After redemption, even invalid words receive the same already-used response.
    for (let i = 0; i < 4; i++) await request('claimant', path, 422, 'POST', { password: 'wrong' });
    await request('claimant', path, 429, 'POST', claim);
  });

  await t.test('a stale tab cannot read a different profile or write a draft or claim to it', async () => {
    const session = await request<Session>('expired', '/auth/get-session');
    const headers = { 'X-Catalog-Scope': session.session.id + '/false' };
    const before = await request('free', '/users/me');
    await request('free', '/users/me', 409, 'GET', undefined, headers);
    await request('free', '/users/me', 409, 'PUT', { displayName: 'Wrong account' }, headers);
    await request('free', '/v1/me/first-class', 409, 'POST', { password: 'sample' }, headers);
    assert.deepEqual(await request('free', '/users/me'), before);
  });

  await t.test('only the owner sees prior claims, including expired and revoked years', async () => {
    const profile = '/users/me';
    const previous = await db.catalogGrant.findFirstOrThrow({
      where: { userId: 'expired', source: 'first-class-provisional' },
    });
    await db.catalogGrant.update({
      where: { id: previous.id },
      data: { startsAt: past, expiresAt: new Date(), revokedAt: null },
    });
    for (const actor of ['expired', 'claimant']) {
      const me = await request<Record<string, unknown>>(actor, profile);
      assert.equal(me.firstClassClaimed, true);
      assert.ok(!('catalogGrants' in me || '_count' in me));
      const body = {
        username: actor,
        isAvsaMember: true,
        localClub: 'Test club',
        otherAffiliation: 'Test',
        firstClassClaimed: false,
      };
      const saved = await request<Record<string, unknown>>(actor, profile, 200, 'PUT', body);
      assert.deepEqual(saved, { ...me, ...body, firstClassClaimed: true });
      assert.deepEqual(await request(actor, profile), saved);
      for (const viewer of [null, 'admin', actor]) {
        const visible = await request<Record<string, unknown>>(viewer, '/users/' + actor);
        assert.ok(!('firstClassClaimed' in visible || '_count' in visible || 'catalogGrants' in visible));
      }
    }
    for (const actor of ['free', 'paid', 'admin']) {
      const me = await request<{ firstClassClaimed: boolean }>(actor, profile);
      assert.equal(me.firstClassClaimed, false);
    }
    await request('expired', '/v1/me/first-class', 422, 'POST', { password: 'second' });
    assert.deepEqual(await request('expired', '/plants/1'), identity);
    assert.equal(await db.catalogGrant.count({ where: { userId: 'expired', source: previous.source } }), 1);
  });

  await t.test('expiry preserves personal history, isolates owners and clears nested data', async (t) => {
    const session = await request<Session>('paid', '/auth/get-session');
    assert.equal(session.catalog.full, true);
    await request('free', '/lists', 409, 'GET', undefined, {
      'X-Catalog-Scope': session.session.id + '/false',
    });
    const list = await request<PlantList>('paid', '/lists', 200, 'POST', { name: 'My Collection' });
    const linked = await request<UserPlant>('paid', '/user-plants', 200, 'POST', {
      catalogPlantId: 1,
      customNotes: 'my history',
      sourceNotes: 'gift',
    });
    const noid = await request<UserPlant>('paid', '/user-plants', 200, 'POST', {
      customName: 'Private NOID',
    });
    const addPath = `/lists/${list.id}/user-plants/${linked.id}`;
    await request('paid', addPath, 200, 'POST');
    const personal = await request<Datasets['collections']>('paid', '/v1/sync/collections');
    assert.equal(personal.plants.length, 2);
    assert.equal(
      personal.items[0].listPlants[0].userPlant.publicId,
      personal.plants.find((p) => p.id === linked.id)?.publicId,
    );
    assert.equal((await request<Datasets['collections']>('free', '/v1/sync/collections')).plants.length, 0);
    assert.equal(JSON.stringify(personal).includes('Restricted description'), false);
    assert.equal(linked.catalogPlant?.primaryPhoto?.imageUrl, 'AVSA_SEEDED-main');
    assert.equal(
      (await request<PlantList[]>('paid', '/lists')).find((item) => item.id === list.id)!.listPlants[0]
        .userPlant.catalogPlant?.description,
      linked.catalogPlant?.description,
    );
    await request('free', '/lists/' + list.id, 404);
    await request('free', addPath, 404, 'POST');
    await request('free', '/user-plants/' + linked.id, 404, 'PUT', { customNotes: 'other' });
    assert.deepEqual(await request<UserPlant[]>('free', '/user-plants'), []);
    assert.equal((await request<Page>('paid', '/plants?search=NOID')).total, 0);

    if (process.env.OFFLINE_BROWSER) {
      await t.test('offline browser lifecycle', async () => {
        const legacy = await db.plantPhoto.create({
          data: { plantId: 4, source: 'AVSA_SEEDED', imageUrl: '/legacy-main.webp' },
        });
        await db.plant.update({ where: { id: 4 }, data: { primaryPhotoId: legacy.id } });
        const { checkBrowser } = await import('./offline-browser.ts');
        await checkBrowser(app, origin, password, server, list.id);
      });
    }
    await db.catalogGrant.updateMany({ where: { userId: 'paid' }, data: { expiresAt: new Date() } });
    await request('paid', '/plants', 409, 'GET', undefined, {
      'X-Catalog-Scope': session.session.id + '/true',
    });
    assert.equal((await request<Session>('paid', '/auth/get-session')).catalog.full, false);
    const rows = await request<UserPlant[]>('paid', '/user-plants');
    assert.deepEqual(
      rows.find((row) => row.id === noid.id),
      noid,
    );
    const expected = { ...linked, catalogPlant: identity };
    assert.deepEqual(
      rows.find((row) => row.id === linked.id),
      expected,
    );
    assert.deepEqual(
      (await request<PlantList[]>('paid', '/lists')).find((item) => item.id === list.id)!.listPlants[0]
        .userPlant,
      expected,
    );
    assert.deepEqual(
      (await request<PlantList>('paid', '/lists/' + list.id)).listPlants[0].userPlant,
      expected,
    );
    assert.deepEqual(
      await request<UserPlant>('paid', '/user-plants', 200, 'POST', { catalogPlantId: 1 }),
      expected,
    );
    assert.deepEqual(
      (await request<UserPlant>('paid', '/user-plants/' + linked.id, 200, 'PUT', { customNotes: 'new' }))
        .catalogPlant,
      identity,
    );
    assert.deepEqual(
      (await request<UserPlant>('free', '/user-plants', 200, 'POST', { catalogPlantId: 1 })).catalogPlant,
      identity,
    );
    await db.plant.update({ where: { id: 1 }, data: { contributionStatus: 'pending' } });
    const hidden = (await request<PlantList[]>('paid', '/lists')).find((item) => item.id === list.id)!
      .listPlants[0].userPlant;
    assert.equal(hidden.catalogPlant, null);
    assert.equal(hidden.catalogPlantId, 1);
    assert.equal(hidden.customNotes, 'new');
    assert.deepEqual(await request('paid', '/plants/1/photos'), []);
    await request('admin', '/plants/1', 404, 'PUT', {});
    await db.session.deleteMany({ where: { userId: 'paid' } });
    await request('paid', '/lists', 401);
    await request('paid', '/plants', 401);
  });

  await t.test('Wishlist has a permanent identity and editable settings', async () => {
    const wishlists = (await request<PlantList[]>('free', '/lists')).filter((l) => l.name === 'Wishlist');
    assert.equal(wishlists.length, 1);
    const wishlist = wishlists[0];
    assert.equal(wishlist.isPublic, false);
    const path = '/lists/' + wishlist.id;
    for (const name of ['Other', 'wishlist', null, { set: 'Other' }]) {
      await request('free', path, 400, 'PUT', { name, isPublic: true });
    }
    assert.equal((await request<PlantList>('free', path)).isPublic, false);
    await request('free', path, 400, 'DELETE');
    await request('admin', path, 404, 'DELETE');
    await request('admin', path, 404, 'PUT', { name: 'Other' });
    await request('free', '/lists', 409, 'POST', { name: ' Wishlist ' });
    await request('free', path, 200, 'PUT', { name: 'Wishlist', description: 'Future', userId: 'admin' });
    await request('free', path, 200, 'PUT', { color: '#abcdef' });
    assert.equal((await request<PlantList>('free', path)).description, 'Future');
    await request('free', path, 200, 'PUT', { isPublic: true });
    assert.equal((await request<PlantList>('free', path)).isPublic, true);
    await request('free', path, 200, 'PUT', { isPublic: false });
  });

  await t.test('list mutations reject malformed IDs and non-scalar fields', async () => {
    for (const body of [
      [],
      {},
      { name: '  ' },
      { name: 'X', description: [] },
      { name: 'X', color: 42 },
      { name: 'X', isPublic: 'true' },
    ])
      await request('free', '/lists', 400, 'POST', body);
    for (const id of ['-1', '0', '1.5', '2147483648', '1junk'])
      await request('free', '/lists/' + id, 404, 'PUT', { name: 'Other' });
  });

  await t.test('populated collection deletion preserves personal history and other memberships', async () => {
    const wishlist = await db.list.findUniqueOrThrow({
      where: { userId_name: { userId: 'free', name: 'Wishlist' } },
    });
    const path = '/lists/' + wishlist.id;
    const list = await db.list.create({ data: { name: 'My Collection', userId: 'free', isDefault: true } });
    const collection = '/lists/' + list.id;
    await request('free', collection, 409, 'PUT', { name: 'Wishlist' });
    const plant = await db.plant.create({ data: { name: 'Synthetic wishlist test' } });
    const personal = await db.userPlant.create({
      data: { userId: 'free', catalogPlantId: plant.id, customNotes: 'keep' },
    });
    const noid = await db.userPlant.create({ data: { userId: 'free', customName: 'Private' } });
    for (const id of [personal.id, noid.id])
      await request('free', collection + '/user-plants/' + id, 200, 'POST');
    await request('free', path + '/user-plants/' + personal.id, 200, 'POST');
    await request('free', path, 400, 'DELETE');
    await request('free', collection + 'junk', 404, 'DELETE');
    await request('admin', collection, 404, 'DELETE');
    const popularity = async () =>
      (await db.plant.findUniqueOrThrow({ where: { id: plant.id } })).collectionCount;
    assert.equal(await popularity(), 1);
    // Force a failure after the popularity update and verify that the transaction rolls back.
    await db.$executeRaw`CREATE FUNCTION fail_list_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic delete failure'; END; $$`;
    await db.$executeRaw`CREATE TRIGGER fail_delete BEFORE DELETE ON "List"
      FOR EACH ROW EXECUTE FUNCTION fail_list_delete()`;
    try {
      await request('free', collection, 500, 'DELETE');
      assert.equal(await popularity(), 1);
      assert.equal((await request<PlantList>('free', collection)).listPlants.length, 2);
    } finally {
      await db.$executeRaw`DROP TRIGGER fail_delete ON "List"`;
    }
    // Competing requests must commit once. The loser may conflict or see the committed deletion.
    const remove = () => fetch(base + collection, { method: 'DELETE', headers: { cookie: cookies.free } });
    const results = await Promise.all([remove(), remove()]);
    const statuses = results.map((response) => response.status).sort();
    assert.equal(statuses[0], 200);
    assert.ok([404, 409].includes(statuses[1]), String(statuses));
    await request('free', collection, 404, 'DELETE');
    assert.equal(await popularity(), 0);
    assert.equal(await db.listPlant.count({ where: { listId: list.id } }), 0);
    assert.equal((await request<PlantList>('free', path)).listPlants[0].userPlant.customNotes, 'keep');
    assert.ok(await db.userPlant.findUnique({ where: { id: noid.id } }));
    assert.equal((await request<Datasets['wishlist']>('free', '/v1/sync/wishlist')).items[0].id, wishlist.id);
  });

  await t.test('only the owner can edit or delete a personal list', async () => {
    const created = await request<PlantList>('free', '/lists', 200, 'POST', { name: 'Seedlings' });
    const path = '/lists/' + created.id;
    assert.equal(created.isPublic, false);
    for (const method of ['PUT', 'DELETE']) {
      await request(null, path, 401, method, { name: 'Other' });
      await request('admin', path, 404, method, { name: 'Other' });
    }
    assert.equal((await request<PlantList>('free', path)).name, 'Seedlings');
    const fields = { name: 'Show plants', description: 'Spring', color: '#3f51b5', isPublic: false };
    await request('free', path, 200, 'PUT', fields);
    const updated = await request<PlantList>('free', path);
    assert.deepEqual(
      {
        name: updated.name,
        description: updated.description,
        color: updated.color,
        isPublic: updated.isPublic,
      },
      fields,
    );
    await request('free', path, 200, 'DELETE');
    await request('free', path, 404);
  });

  await t.test(
    'only admins can create and edit a published cultivar, independently of paid access',
    async () => {
      const fields = { name: 'New Violet', regNum: '', hybridizer: 'Test grower' };
      await request(null, '/plants', 401, 'POST', fields);
      await request('free', '/plants', 403, 'POST', fields);
      const created = await request<PlantDetail>('admin', '/plants', 200, 'POST', fields);
      assert.equal(created.name, fields.name);
      assert.equal(created.hybridizer, undefined);
      const path = '/plants/' + created.id;
      await request('free', path, 403, 'PUT', { name: 'Other' });
      await request('admin', path, 200, 'PUT', { name: fields.name, regNum: '789' });
      assert.deepEqual(await request('admin', path), { id: created.id, name: fields.name, regNum: '789' });
      assert.equal(
        (await db.plant.findUniqueOrThrow({ where: { id: created.id } })).hybridizer,
        fields.hybridizer,
      );
    },
  );

  await t.test(
    'public profiles expose only public counts, self-reported membership and web links',
    async () => {
      const userId = 'claimant';
      const path = '/users/claimant';
      for (const website of [
        'javascript:void(0)',
        'data:text/plain,hello',
        'ftp://example.org',
        'http://example.org/',
        '/relative',
      ]) {
        await request(userId, '/users/me', 400, 'PUT', { website });
      }
      for (const website of ['https://example.org/', '']) {
        await request(userId, '/users/me', 200, 'PUT', { website });
        assert.equal((await request<PublicProfile>(null, path)).website, website || null);
      }
      await request(userId, '/users/me', 400, 'PUT', { socialFacebook: 'http://facebook.com/test' });
      const socialFacebook = 'https://facebook.com/test';
      await request(userId, '/users/me', 200, 'PUT', { socialFacebook });
      assert.equal((await request<PublicProfile>(null, path)).socialFacebook, socialFacebook);
      await db.user.update({
        where: { id: userId },
        data: { website: 'http://example.org/legacy', socialFacebook: 'http://facebook.com/legacy' },
      });
      const wishlist = await db.list.findFirstOrThrow({ where: { userId, name: 'Wishlist' } });
      const { id: catalogPlantId } = await db.plant.create({ data: { name: 'Published fixture' } });
      const privatePlant = await db.userPlant.create({ data: { userId, catalogPlantId } });
      await db.listPlant.create({ data: { listId: wishlist.id, userPlantId: privatePlant.id } });
      assert.equal((await request<PublicProfile>(null, path)).stats.totalPlants, 0);
      const visible = await db.userPlant.create({ data: { userId, catalogPlantId } });
      const noid = await db.userPlant.create({ data: { userId, customName: 'Private' } });
      const hidden = await db.plant.create({
        data: { name: 'Unpublished fixture', contributionStatus: 'pending' },
      });
      const pending = await db.userPlant.create({ data: { userId, catalogPlantId: hidden.id } });
      await db.plantPhoto.createMany({
        data: [
          { userId, plantId: catalogPlantId, imageUrl: 'published' },
          { userId, plantId: catalogPlantId, imageUrl: 'pending', pending: true },
          { userId, plantId: catalogPlantId, imageUrl: 'archive', source: 'ARCHIVE' },
          { userId, plantId: hidden.id, imageUrl: 'unpublished' },
        ],
      });
      await db.review.createMany({
        data: [catalogPlantId, hidden.id].map((plantId) => ({ plantId, userId, content: 'Fixture' })),
      });
      for (const name of ['First', 'Second']) {
        const list = await db.list.create({ data: { userId, name, isPublic: true } });
        await db.listPlant.createMany({
          data: [visible, noid, pending].map(({ id }) => ({ listId: list.id, userPlantId: id })),
        });
      }
      for (const viewer of [null, 'free', userId]) {
        const profile = await request<PublicProfile>(viewer, path);
        assert.equal(profile.website, null);
        assert.equal(profile.socialFacebook, null);
        assert.equal(profile.selfReportedAvsaMember, true);
        assert.equal(profile.stats.publicLists, 2);
        assert.equal(profile.stats.photosContributed, 1);
        assert.equal(profile.stats.reviewsWritten, 1);
        assert.doesNotMatch(JSON.stringify(profile), /Private|Unpublished fixture/);
        assert.ok(!('isAvsaMember' in profile));
        assert.equal(profile.stats.totalPlants, 1);
        assert.deepEqual(
          profile.lists.map((list) => list.plantCount),
          [1, 1],
        );
      }
      await request(userId, '/users/me', 200, 'PUT', { profileIsPublic: false });
      await request(null, path, 404);
      await request('free', path, 404);
      await request(userId, path);
    },
  );

  await t.test('internal query errors stay out of profile and statistics responses', async (t) => {
    const fail = () => {
      throw new Error('private database details');
    };
    // Prisma delegates expose methods through a proxy without method descriptors.
    const { findUnique } = db.user;
    const { findMany } = db.tag;
    t.after(() => {
      db.user.findUnique = findUnique;
      db.tag.findMany = findMany;
    });
    db.user.findUnique = fail;
    db.tag.findMany = fail;
    for (const path of ['/users/check-username/fixture', '/users/fixture', '/admin/stats']) {
      const actor = path === '/admin/stats' ? 'admin' : null;
      assert.deepEqual(await request(actor, path, 500), { error: 'Request failed' });
    }
  });

  await t.test('security headers cover even unauthenticated error responses', async () => {
    const response = await fetch(base + '/users/me');
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.match(response.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  });

  await t.test('username checks and saves agree on format and length', async () => {
    for (const username of ['me', 'bad-name', 'x'.repeat(31)]) {
      const check = await request<{ available: boolean; reason: string }>(
        null,
        '/users/check-username/' + username,
      );
      assert.equal(check.available, false);
      const save = await request<{ error: string }>('free', '/users/me', 400, 'PUT', { username });
      assert.equal(save.error, check.reason);
    }
    assert.deepEqual(await request(null, '/users/check-username/abc'), { available: true });
  });

  await t.test('session rate limits do not block password or passkey sign-in', async () => {
    let response: Response | undefined;
    for (let i = 0; i <= rateLimits.sessionChecks.limit; i++) {
      response = await fetch(base + '/auth/get-session');
      await response.text();
      if (response.status === 429) break;
      assert.equal(response.status, 200);
    }
    assert.equal(response?.status, 429);
    assert.ok(Number(response.headers.get('Retry-After')) > 0);
    await request(
      null,
      '/auth/sign-in/email',
      200,
      'POST',
      { email: 'free@example.invalid', password },
      { origin },
    );
    await request(null, '/auth/passkey/generate-authenticate-options', 200, 'GET', undefined, { origin });
  });
});
