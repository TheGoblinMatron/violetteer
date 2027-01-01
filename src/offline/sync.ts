import type { Records } from '../../shared/offline.ts';
import { refreshRecords, permitted, type Identity } from './download.ts';

type Mode = 'data' | 'photos';
type Settings = { account: string; photos: boolean };
type Status = {
  phase: 'idle' | 'records' | 'photos' | 'ready' | 'storage' | 'error' | 'incomplete' | 'paused';
  count: number;
  total: number;
  online: boolean;
  loading: boolean;
  signedOut: boolean;
  full: boolean;
  preference?: Settings | null;
  meta?: Records['meta'] | null;
  read?: ReturnType<typeof createReader> | null;
};

import { createReader } from './reader.ts';
import { keyFor, photoCache, syncPhotos, transact } from './storage.ts';

const preferenceKey = 'violetteer:offline';
const logout = 'violetteer:logout';
const listeners = new Set<() => void>();
const channel = globalThis.BroadcastChannel && new BroadcastChannel('violetteer:sync');
let current: Status = {
  count: 0,
  total: 0,
  full: false,
  phase: 'idle',
  online: navigator.onLine,
  loading: Boolean(localStorage.getItem(preferenceKey)),
  signedOut: Boolean(localStorage.getItem(logout)),
};
let active: AbortController | null;
let records: Records | null;
let pending: Promise<void>;
let identity: Identity | null;
let generation = 0;
const lock = async <T>(work: () => Promise<T>) =>
  navigator.locks ? navigator.locks.request('violetteer-sync', work) : work();
const publish = (patch: Partial<Status>) => {
  current = { ...current, ...patch };
  listeners.forEach((listener) => listener());
};
export const getStatus = () => current;
export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function preferenceFor(): Settings | null {
  try {
    const settings = JSON.parse(localStorage.getItem(preferenceKey) || 'null');
    return typeof settings?.account === 'string' && typeof settings.photos === 'boolean' ? settings : null;
  } catch {
    return null;
  }
}
function install(data: Records) {
  const full = permitted(data.meta);
  const read = createReader(data, full);
  records = data;
  publish({ read, meta: data.meta, full, loading: false });
}

async function restore() {
  const version = generation;
  const preference = preferenceFor();
  if (!preference || current.signedOut) return publish({ loading: false });
  try {
    const data = await transact();
    if (version !== generation) return;
    if (data.meta?.account === preference.account && data.catalog && data.collections && data.wishlist) {
      install({
        ...data,
        meta: data.meta,
        catalog: data.catalog,
        collections: data.collections,
        wishlist: data.wishlist,
      });
      if (preference.photos && permitted(data.meta)) {
        const keys = new Set(
          (await (await caches.open(photoCache)).keys()).map((r) => new URL(r.url).pathname),
        );
        if (version !== generation) return;
        const items = data.photos?.items || [];
        const count = items.filter((item) => keys.has(keyFor(item))).length;
        publish({
          count,
          total: items.length,
          phase: data.photos && count === items.length ? 'ready' : 'paused',
        });
      } else publish({ phase: 'ready' });
    }
  } catch {
    publish({ phase: 'error' });
  } finally {
    publish({ loading: false, preference: preferenceFor() });
  }
}
restore();

function cancel() {
  generation++;
  active?.abort();
}

export async function configure(account: string | null, mode: Mode | null, signOut = false) {
  cancel();
  const settings = mode && account ? { account, photos: mode === 'photos' } : null;
  if (settings) localStorage.setItem(preferenceKey, JSON.stringify(settings));
  else localStorage.removeItem(preferenceKey);
  if (signOut) localStorage.setItem(logout, 'pending');
  const version = generation;
  const keep = settings && records?.meta.account === account;
  if (!keep) records = null;
  publish({
    preference: settings,
    phase: 'idle',
    count: 0,
    total: 0,
    signedOut: signOut || current.signedOut,
    ...(!keep && { read: null, meta: null, full: false }),
  });
  if (signOut) identity = null;
  if (settings && !navigator.onLine && !identity) publish({ phase: 'paused' });
  try {
    await lock(async () => {
      if (!settings) {
        await transact({
          meta: null,
          collections: null,
          wishlist: null,
          ...(!signOut && { catalog: null, photos: null }),
        });
      } else if (!settings.photos) {
        await transact({ photos: null });
      }
      if (!signOut && !settings?.photos) await caches.delete(photoCache);
    });
    if (version !== generation) return;
    if (keep && records && !settings.photos) install({ ...records, photos: undefined });

    if (settings) {
      navigator.storage?.persist?.().catch(() => {});
      sync();
    }
  } catch (error) {
    failure(error);
  }
}

export function allowLogin() {
  localStorage.removeItem(logout);
  publish({ signedOut: false });
}

export function connect(
  session: { user: { id: string }; session: { id: string }; catalog: { full: boolean } } | null,
  revalidate: () => void,
) {
  const previous = identity;
  identity = session?.user
    ? { account: session.user.id, scope: session.session.id + '/' + session.catalog.full, revalidate }
    : null;
  const preference = preferenceFor();
  if (!preference || current.signedOut) return;
  if (!session || !identity || identity.account !== preference.account) {
    cancel();
    localStorage.removeItem(preferenceKey);
    records = null;
    publish({ preference: null, meta: null, read: null, full: false, phase: 'idle' });
    lock(() => transact({ meta: null, collections: null, wishlist: null })).catch(failure);
    return;
  }
  if (!session.catalog.full && current.full) restrict();
  if (current.phase !== 'storage' && previous?.scope !== identity.scope) sync();
}

export function restrict() {
  cancel();
  if (!records) return;
  const meta = { ...records.meta, full: false };
  install({ ...records, meta });
  lock(() => transact({ meta })).catch(failure);
}

function failure(error: unknown) {
  if (!(error instanceof Error)) return publish({ phase: 'error' });
  if (error.name === 'AbortError') return;
  publish({ phase: error.name === 'QuotaExceededError' ? 'storage' : navigator.onLine ? 'error' : 'paused' });
}

async function refresh(settings: Settings, signal: AbortSignal, user: Identity, onRecords: () => void) {
  const old = await transact();
  const data = await refreshRecords(old, signal, user);
  const changed = {
    ...(old.catalog !== data.catalog && { catalog: data.catalog }),
    ...(old.collections !== data.collections && { collections: data.collections }),
    ...(old.wishlist !== data.wishlist && { wishlist: data.wishlist }),
    ...(old.photos !== data.photos && data.photos && { photos: data.photos }),
  };
  signal.throwIfAborted();
  const full = permitted(data.meta);
  const read = createReader(data, full);
  await transact({ ...changed, meta: data.meta });
  signal.throwIfAborted();
  records = data;
  publish({ read, meta: data.meta, full, phase: settings.photos && full ? 'photos' : 'ready' });
  onRecords();
  channel?.postMessage('records');
  if (settings.photos && full && data.photos) {
    const complete = await syncPhotos(data.photos.items, signal, (count, total) => {
      if (!signal.aborted && (count < 10 || count % 25 === 0 || count === total || total !== current.total))
        publish({ count, total });
    });
    signal.throwIfAborted();
    publish({ phase: complete ? 'ready' : 'incomplete' });
  }
}

export function sync(afterWrite = false): Promise<void> | undefined {
  const settings = preferenceFor();
  if (!identity || !settings || identity.account !== settings.account || current.signedOut) return;
  if (!navigator.onLine) {
    publish({ phase: 'paused' });
    return;
  }
  if (active) {
    if (!afterWrite && !active.signal.aborted) return pending;
    active.abort();
    return pending.then(() => sync(afterWrite));
  }
  // A write waits for records, never for a potentially large photo queue.
  let notify!: () => void;
  const committed = new Promise<void>((resolve) => {
    notify = resolve;
  });
  const controller = new AbortController();
  active = controller;
  const user = identity;
  publish({ phase: 'records' });
  pending = lock(async () => {
    controller.signal.throwIfAborted();
    await refresh(settings, controller.signal, user, notify);
  })
    .catch((error) => {
      if (!controller.signal.aborted) failure(error);
      controller.abort();
    })
    .finally(() => {
      notify();
      active = null;
    });
  return afterWrite ? committed : pending;
}

window.addEventListener('offline', () => {
  active?.abort();
  publish({ online: false, ...(active && { phase: 'paused' }) });
});
window.addEventListener('online', () => {
  publish({ online: true });
  if (current.phase !== 'storage') sync();
});
window.addEventListener('storage', (event) => {
  if (event.key === preferenceKey || event.key === logout) {
    cancel();
    window.location.reload();
  }
});
channel?.addEventListener('message', (event) => {
  if (event.data === 'records' && !active && preferenceFor()?.account === identity?.account) restore();
});
