import { permitted, refreshRecords, restorable, validateSnapshot } from '../src/offline/download.ts';
import type { Records } from '../shared/offline.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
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
  assert.equal((await run()).complete, true);
  assert.equal((await run()).complete, true);
  assert.deepEqual(
    fetch.mock.calls.map((call) => call.arguments[0]),
    ['/thumb/b', '/thumb/b'],
  );
});

const session = { account: 'first', scope: 'session/true', revalidate() {} };

test('the paid view ends at the exact deadline, including on a restored device', () => {
  const data = fixtures();
  const expiry = Date.parse(data.meta.expiresAt!);
  assert.ok(permitted(data.meta, expiry - 1));
  assert.ok(!permitted(data.meta, expiry));
  assert.ok(!permitted({ ...data.meta, expiresAt: null }, expiry - 1));
  assert.ok(!permitted({ ...data.meta, full: false }, expiry - 1));
  assert.ok(restorable(data, 'first'));
  assert.equal(restorable(data, 'another'), false);
  assert.ok(!restorable({ ...data, collections: undefined }, 'first'));
  assert.ok(!restorable({ ...data, catalog: { ...data.catalog, full: false } }, 'first'));
});

test('invalid snapshots cannot replace the last good copy', () => {
  const data = fixtures();
  const row = data.catalog.items[0];
  for (const items of [[row, row], [{ ...row, searchKeys: [null] }], [null]]) {
    assert.throws(() => validateSnapshot('catalog', { schemaVersion: 1, items }));
  }
  assert.throws(() => validateSnapshot('collections', { schemaVersion: 1, items: [] }));
  assert.throws(() => validateSnapshot('photos', { schemaVersion: 2, items: [] }));
  assert.throws(() =>
    validateSnapshot('wishlist', { schemaVersion: 1, items: [{ publicId: 'a', listPlants: [{}] }] }),
  );
});

test('reuse only complete same-scope copies and repair a broken local dataset on refresh', async (t) => {
  const data = fixtures();
  const signal = new AbortController().signal;
  const validators = new Map<string, string | null>();
  t.mock.method(globalThis, 'fetch', async (url: string, { headers }: { headers: Headers }) => {
    assert.equal(headers.get('X-Catalog-Scope'), session.scope);
    const name = url.split('/').pop()!;
    if (name === 'access') return Response.json(data.meta);
    const etag = headers.get('If-None-Match');
    validators.set(name, etag);
    if (etag) {
      assert.equal(etag, '"' + name + '"');
      return new Response(null, { status: 304 });
    }
    return Response.json(data[name as keyof Records], { headers: { etag: '"' + name + '"' } });
  });
  const first = await refreshRecords({}, signal, session);
  assert.deepEqual([...validators.values()], [null, null, null, null]);
  const next = await refreshRecords(first, signal, session);
  for (const key of ['catalog', 'photos', 'collections', 'wishlist'] as const)
    assert.equal(next[key], first[key]);
  next.catalog.items.push(next.catalog.items[0]);
  assert.equal(restorable(next, session.account), false);
  const repaired = await refreshRecords(next, signal, session);
  assert.equal(validators.get('catalog'), null);
  assert.equal(repaired.catalog.items.length, 2);
  assert.equal(repaired.wishlist, next.wishlist);
});

test('a different free account cannot reuse validators for paid or personal data', async (t) => {
  const old = fixtures();
  for (const key of ['catalog', 'collections', 'wishlist'] as const) old[key].etag = '"private"';
  const account = 'second';
  t.mock.method(globalThis, 'fetch', async (url: string, { headers }: { headers: Headers }) => {
    assert.equal(headers.has('If-None-Match'), false);
    assert.ok(!url.endsWith('/photos'));
    if (url.endsWith('/access')) return Response.json({ account, full: false, expiresAt: null });
    return Response.json({ schemaVersion: 1, items: [], plants: [] });
  });
  const result = await refreshRecords(old, new AbortController().signal, {
    ...session,
    account,
    scope: 'next/false',
  });
  assert.equal(result.catalog.full, false);
  assert.equal(result.photos, undefined);
  assert.deepEqual(result.collections.plants, []);
  assert.equal(result.meta.account, account);
});

test('unexpected validators, scope changes and late responses fail closed', async (t) => {
  let response: Response;
  const revalidate = t.mock.fn();
  const controller = new AbortController();
  const run = () => refreshRecords({}, controller.signal, { ...session, revalidate });
  t.mock.method(globalThis, 'fetch', async () => response);
  for (const status of [401, 403, 409]) {
    response = new Response(null, { status });
    await assert.rejects(run(), /Sync failed/);
  }
  response = Response.json({ ...fixtures().meta, account: 'other' });
  await assert.rejects(run(), /Access changed/);
  assert.equal(revalidate.mock.callCount(), 4);
  response = new Response(null, { status: 304 });
  await assert.rejects(run(), /Sync failed/);
  response = new Response('<html>sign in</html>');
  await assert.rejects(run(), SyntaxError);
  response = new Response(null, { status: 401 });
  const pending = run();
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(revalidate.mock.callCount(), 4);
});

test('missing thumbnails and HTML responses are never cached, and cancellation blocks late writes', async (t) => {
  const controller = new AbortController();
  const put = t.mock.fn(async () => {});
  const cache = { keys: async () => [], delete: async () => false, put };
  const items = [
    { publicId: 'missing', version: 'v1', thumbnailUrl: null },
    { publicId: 'p', version: 'v2', thumbnailUrl: '/thumb/p' },
  ];
  const run = () => syncPhotos(items, controller.signal, () => {}, { open: async () => cache });
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('<html>login</html>'));
  assert.equal((await run()).complete, false);
  assert.equal(fetch.mock.callCount(), 1);
  fetch.mock.mockImplementation(async () => {
    controller.abort();
    return new Response('photo', { headers: { 'Content-Type': 'image/webp' } });
  });
  await assert.rejects(run(), { name: 'AbortError' });
  assert.equal(put.mock.callCount(), 0);
});

test('obsolete photo inventory cannot attach a withdrawn thumbnail to a new listing', async () => {
  const data = fixtures();
  data.catalog.items[0].primaryPhoto = { publicId: 'replacement' };
  const read = createReader(data, true);
  assert.equal((await read('/api/plants/1')!.json()).primaryPhoto, null);
});

test('legacy gaps do not block readiness, and transient failures recover automatically', async (t) => {
  const progress = t.mock.fn();
  const put = t.mock.fn(async () => {});
  const store = { open: async () => ({ keys: async () => [], delete: async () => false, put }) };
  const missing = { publicId: 'legacy', version: 'v1', thumbnailUrl: null };
  const photo = { publicId: 'new', version: 'v1', thumbnailUrl: '/api/media/thumb.webp' };
  const signal = new AbortController().signal;
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    const attempt = fetch.mock.callCount() + 1;
    if (attempt === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '0' } });
    if (attempt === 2) throw new TypeError('connection reset');
    return new Response('photo', { headers: { 'Content-Type': 'image/webp' } });
  });
  assert.equal((await syncPhotos([missing], signal, progress, store)).complete, true);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await syncPhotos([missing, photo], signal, progress, store)).complete, true);
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(put.mock.callCount(), 1);
  assert.deepEqual(progress.mock.calls.at(-1)?.arguments.slice(0, 2), [1, 1]);
});

test('cancellation interrupts a rate limit wait without retrying', async (t) => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    setTimeout(() => controller.abort(), 10);
    return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
  });
  const items = [{ publicId: 'p', version: 'v1', thumbnailUrl: '/thumb' }];
  const store = {
    open: async () => ({ keys: async () => [], delete: async () => false, put: async () => {} }),
  };
  await assert.rejects(
    syncPhotos(items, controller.signal, () => {}, store),
    { name: 'AbortError' },
  );
  assert.equal(fetch.mock.callCount(), 1);
});

function photoBatch(size: number, prefix = '/thumb/') {
  return Array.from({ length: size }, (_, index) => ({
    publicId: String(index),
    version: 'v1',
    thumbnailUrl: prefix + index,
  }));
}

function imageResponse(status = 200) {
  return new Response('photo', { status, headers: { 'Content-Type': 'image/webp' } });
}

function runBatch(
  items: ReturnType<typeof photoBatch>,
  put: (path: string, response: Response) => Promise<void>,
  progress = (_saved: number, _total: number) => {},
) {
  return syncPhotos(items, new AbortController().signal, progress, {
    open: async () => ({ keys: async () => [], delete: async () => false, put }),
  });
}

test('hosted downloads share a start budget across all workers, including absolute URLs', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const fetch = t.mock.method(globalThis, 'fetch', async () => imageResponse());
  const items = [
    ...photoBatch(4, '/api/media/'),
    { publicId: 'abs', version: 'v1', thumbnailUrl: 'https://example.invalid/api/media/4' },
  ];
  const batch = runBatch(items, async () => {});
  // Let workers settle after each tick without advancing the mocked clock.
  await setImmediate();
  assert.equal(fetch.mock.callCount(), 1);
  for (let started = 1; started < items.length; started++) {
    t.mock.timers.tick(124);
    await setImmediate();
    assert.equal(fetch.mock.callCount(), started);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(fetch.mock.callCount(), started + 1);
  }
  assert.equal((await batch).complete, true);
});

test('a quota failure cancels a sibling retry and keeps the original storage error', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) =>
    url.endsWith('0')
      ? imageResponse()
      : new Response(null, { status: 429, headers: { 'Retry-After': '1' } }),
  );
  const quota = new DOMException('full', 'QuotaExceededError');
  await assert.rejects(
    runBatch(photoBatch(2), async () => {
      throw quota;
    }),
    (error) => error === quota,
  );
  assert.equal(fetch.mock.callCount(), 2);
});

test('a 404 skips only this sync and the same thumbnail URL can recover', async (t) => {
  const items = photoBatch(1);
  const put = t.mock.fn(async () => {});
  const progress = t.mock.fn((_saved: number, _total: number) => {});
  const fetch = t.mock.method(globalThis, 'fetch', async () => imageResponse(404));
  assert.deepEqual(await runBatch(items, put, progress), {
    complete: true,
    missingKeys: ['/offline-photo/0/v1'],
  });
  assert.deepEqual(progress.mock.calls.at(-1)?.arguments, [0, 0]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(put.mock.callCount(), 0);

  fetch.mock.mockImplementation(async () => imageResponse());
  assert.deepEqual(await runBatch(items, put, progress), { complete: true, missingKeys: [] });
  assert.deepEqual(progress.mock.calls.at(-1)?.arguments, [1, 1]);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(put.mock.callCount(), 1);
});

test('permanent failures and partial content stay out of cache without blocking other photos', async (t) => {
  const statuses = [401, 403, 404, 206, ...Array<number>(13).fill(200)];
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string) =>
    imageResponse(statuses[Number(url.split('/').pop())]),
  );
  const put = t.mock.fn(async () => {});
  const progress = t.mock.fn((_saved: number, _total: number) => {});
  assert.equal((await runBatch(photoBatch(statuses.length), put, progress)).complete, false);
  assert.equal(put.mock.callCount(), 13);
  assert.equal(fetch.mock.callCount(), 17);
  assert.deepEqual(progress.mock.calls.at(-1)?.arguments, [13, 16]);
});

test('repeated throttling and excessive Retry-After values stop the queue', async (t) => {
  for (const [value, expected] of [
    ['0', 3],
    ['9999999999', 1],
    [new Date(Date.now() + 3600000).toUTCString(), 1],
  ] as const) {
    const fetch = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response(null, { status: 429, headers: { 'Retry-After': value } }),
    );
    const put = t.mock.fn(async () => {});
    assert.equal((await runBatch(photoBatch(8, '/api/media/'), put)).complete, false);
    assert.equal(fetch.mock.callCount(), expected);
    assert.equal(put.mock.callCount(), 0);
    fetch.mock.restore();
  }
});

test('request timeouts and service outages are retried with a finite budget', async (t) => {
  for (const status of [408, 500, 503]) {
    const fetch = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response(null, { status, headers: { 'Retry-After': '0' } }),
    );
    assert.equal((await runBatch(photoBatch(1), async () => {})).complete, false);
    assert.equal(fetch.mock.callCount(), 3);
    fetch.mock.restore();
  }
});
