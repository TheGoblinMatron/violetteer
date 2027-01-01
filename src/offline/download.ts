import type { Access, Datasets, Records } from '../../shared/offline.ts';

export type Identity = { account: string; scope: string; revalidate: () => void };

export function permitted(meta: Access, now = Date.now()) {
  return meta.full && meta.expiresAt !== null && Date.parse(meta.expiresAt) > now;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
function linked(value: unknown): value is Record<string, unknown> & { publicId: string } {
  return object(value) && typeof value.publicId === 'string' && value.publicId.length > 0;
}

export function validateSnapshot<K extends keyof Datasets>(
  name: K,
  data: unknown,
): asserts data is Datasets[K] {
  if (!object(data) || data.schemaVersion !== 1 || !Array.isArray(data.items))
    throw new Error('Unsupported snapshot');
  const seen = new Set<string>();
  for (const item of data.items) {
    if (!linked(item) || seen.has(item.publicId)) throw new Error('Invalid record identity');
    seen.add(item.publicId);
    if (name === 'catalog') {
      if (
        typeof item.id !== 'number' ||
        typeof item.name !== 'string' ||
        !Array.isArray(item.searchKeys) ||
        !item.searchKeys.every((k) => typeof k === 'string')
      )
        throw new Error('Invalid catalog');
    } else if (name === 'photos') {
      if (
        typeof item.version !== 'string' ||
        typeof item.cultivar !== 'string' ||
        (item.thumbnailUrl !== null && typeof item.thumbnailUrl !== 'string')
      )
        throw new Error('Invalid image inventory');
    } else if (
      !Array.isArray(item.listPlants) ||
      !item.listPlants.every((entry) => linked(entry) && linked(entry.userPlant))
    )
      throw new Error('Invalid membership');
  }
  if (name === 'collections' && (!Array.isArray(data.plants) || !data.plants.every(linked)))
    throw new Error('Invalid personal plants');
}

function valid<K extends keyof Datasets>(name: K, data: unknown): data is Datasets[K] {
  try {
    validateSnapshot(name, data);
    return true;
  } catch {
    return false;
  }
}

export function restorable(data: Partial<Records>, account: string): data is Records {
  return (
    data.meta?.account === account &&
    typeof data.meta.full === 'boolean' &&
    (!data.meta.full || data.catalog?.full === true) &&
    valid('catalog', data.catalog) &&
    valid('collections', data.collections) &&
    valid('wishlist', data.wishlist) &&
    (!data.photos || valid('photos', data.photos))
  );
}

export async function refreshRecords(
  old: Partial<Datasets> & { meta?: Records['meta'] },
  signal: AbortSignal,
  user: Identity,
) {
  async function request(name: string, etag?: string) {
    const headers = new Headers({ 'X-Catalog-Scope': user.scope });
    if (etag) headers.set('If-None-Match', etag);
    const response = await fetch('/api/v1/sync/' + name, { headers, signal, cache: 'no-store' });
    signal.throwIfAborted();
    if ([401, 403, 409].includes(response.status)) user.revalidate();
    if (!response.ok && !(response.status === 304 && etag)) throw new Error('Sync failed');
    return response;
  }
  const access: Access = await (await request('access')).json();
  if (access.account !== user.account || access.full !== user.scope.endsWith('/true')) {
    user.revalidate();
    throw new Error('Access changed');
  }
  async function load<K extends keyof Datasets>(name: K): Promise<Datasets[K]> {
    const saved = old[name];
    const reusable =
      name === 'catalog'
        ? old.catalog?.full === access.full
        : name === 'photos' || old.meta?.account === user.account;
    // A validator is useful only when we can consume the corresponding body.
    const previous = reusable && saved?.etag && valid(name, saved) ? saved : undefined;
    const response = await request(name, previous?.etag);
    if (response.status === 304 && previous) return previous;
    const data: unknown = await response.json();
    validateSnapshot(name, data);
    return { ...data, etag: response.headers.get('ETag') ?? undefined };
  }
  const [catalog, collections, wishlist, photos] = await Promise.all([
    load('catalog'),
    load('collections'),
    load('wishlist'),
    access.full ? load('photos') : undefined,
  ]);
  signal.throwIfAborted();
  catalog.full = access.full;
  return { catalog, collections, wishlist, photos, meta: { ...access, time: Date.now() } };
}
