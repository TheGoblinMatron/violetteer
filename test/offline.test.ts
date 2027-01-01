import type { Records } from '../shared/offline.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createReader } from '../src/offline/reader.ts';
import { syncPhotos } from '../src/offline/storage.ts';

function fixtures(): Records {
  const fields = {
    customName: null,
    customHybridizer: null,
    customBlossom: null,
    customFoliage: null,
    customHabit: null,
    customNotes: null,
    dateAcquired: null,
    sourceNotes: null,
    catalogPlant: null,
  };
  return {
    meta: { account: 'first', time: 1, expiresAt: '2031-01-01', full: true },
    catalog: {
      schemaVersion: 1,
      full: true,
      items: [
        {
          id: 1,
          publicId: 'a',
          name: 'Violet',
          regNum: '12',
          searchKeys: ['violet', 'голубой', 'blue'],
          hybridizer: 'Restricted',
          primaryPhoto: { publicId: 'p' },
          popularityRank: 0,
          recentRank: 1,
          plantTags: [
            {
              id: 1,
              source: 'auto',
              tag: { displayName: 'Blue', color: null, sortOrder: 0, id: 1, name: 'blue', category: 'color' },
            },
          ],
        },
        {
          id: 2,
          publicId: 'b',
          regNum: null,
          name: 'Alba',
          searchKeys: ['alba'],
          plantTags: [],
          popularityRank: 1,
          recentRank: 0,
        },
      ],
    },
    photos: {
      schemaVersion: 1,
      items: [
        {
          version: 'v1',
          publicId: 'p',
          source: 'ARCHIVE',
          photographerName: null,
          cultivar: 'a',
          thumbnailUrl: 'thumb',
        },
      ],
    },
    collections: {
      schemaVersion: 1,
      items: [],
      plants: [
        { ...fields, id: 8, publicId: 'owner', catalogPlant: { publicId: 'a' }, customNotes: 'saved' },
        { ...fields, id: 9, publicId: 'private', customName: 'Private NOID' },
      ],
    },
    wishlist: {
      schemaVersion: 1,
      items: [
        {
          id: 1,
          publicId: 'list',
          description: null,
          color: null,
          isDefault: true,
          isPublic: false,
          createdAt: '2026-01-01',
          name: 'Wishlist',
          listPlants: [{ id: 2, publicId: 'entry', userPlant: { publicId: 'owner' } }],
        },
      ],
    },
  };
}

function reader(paid: boolean) {
  const local = createReader(fixtures(), paid);
  return (path: string) => {
    const result = local(path);
    assert.ok(result);
    return result;
  };
}

test('free projection matches aliases without leaking saved paid fields through lists or details', async () => {
  const read = reader(false);
  const identity = { id: 1, name: 'Violet', regNum: '12' };
  const page = await read('/api/plants?search=Голубой,bl-ue').json();
  assert.deepEqual(page.plants, [identity]);
  assert.deepEqual(await read('/api/plants/1').json(), identity);
  assert.equal(read('/api/plants?hasPhotos=true').status, 403);
  const [list] = await read('/api/lists').json();
  assert.deepEqual(list.listPlants[0].userPlant.catalogPlant, identity);
  assert.equal(list.listPlants[0].userPlant.customNotes, 'saved');
  assert.equal((await read('/api/plants?search=NOID').json()).total, 0);
  assert.equal((await read('/api/user-plants').json())[1].customName, 'Private NOID');
});

test('local filters, page counts, sort ranks and missing records', async () => {
  const read = reader(true);
  const result = await read('/api/plants?sortBy=recent&limit=1').json();
  assert.equal(result.totalPages, 2);
  assert.equal(result.plants[0].id, 2);
  const filtered = await read('/api/plants?tags=blue&hasPhotos=true').json();
  assert.equal(filtered.total, 1);
  assert.equal(filtered.plants[0].primaryPhoto.thumbnailUrl, 'thumb');
  assert.equal(read('/api/plants/3').status, 404);
  const data = fixtures();
  data.collections.plants = [];
  assert.throws(() => createReader(data, true), /Membership/);
});

test('photo refresh skips saved versions, removes withdrawn files and resumes after quota failure', async (t) => {
  const files = new Set(['/offline-photo/removed/old', '/offline-photo/a/v1']);
  const cache = {
    keys: async () => [...files].map((key) => new Request('https://example.invalid' + key)),
    delete: async (req: Request) => files.delete(new URL(req.url).pathname),
    put: async (_key: string): Promise<void> => {
      throw new DOMException('full', 'QuotaExceededError');
    },
  };
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response('photo', {
        headers: { 'Content-Type': 'image/webp' },
      }),
  );
  const run = () =>
    syncPhotos(
      ['a', 'b'].map((publicId) => ({
        publicId,
        version: 'v1',
        thumbnailUrl: '/thumb/' + publicId,
      })),
      new AbortController().signal,
      () => {},
      { open: async () => cache },
    );
  await assert.rejects(run(), { name: 'QuotaExceededError' });
  assert.deepEqual([...files], ['/offline-photo/a/v1']);
  cache.put = async (key) => {
    files.add(key);
  };
  assert.equal(await run(), true);
  assert.equal(await run(), true);
  assert.deepEqual(
    fetch.mock.calls.map((call) => call.arguments[0]),
    ['/thumb/b', '/thumb/b'],
  );
});
