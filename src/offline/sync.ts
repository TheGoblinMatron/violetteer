import type { Records } from '../../shared/offline.ts';
import { refreshRecords, permitted, restorable, type Identity } from './download.ts';

import { createReader } from './reader.ts';
import { downloadable, keyFor, photoCache, syncPhotos, transact } from './storage.ts';

type Mode = 'data' | 'photos';
type Settings = { account: string; photos: boolean };
type Status = {
  phase: 'idle' | 'records' | 'photos' | 'ready' | 'storage' | 'error' | 'incomplete' | 'paused';
  count: number;
  total: number;
  missing: number;
  online: boolean;
  loading: boolean;
  signedOut: boolean;
  full: boolean;
  preference?: Settings | null;
  pendingMode?: Mode;
  meta?: Records['meta'] | null;
  read?: ReturnType<typeof createReader> | null;
};

const preferenceKey = 'violetteer:offline';
const logout = 'violetteer:logout';
const listeners = new Set<() => void>();
function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function syncChannel() {
  try {
    return new BroadcastChannel('violetteer:sync');
  } catch {
    // Browsers can deny cross-tab messaging in restricted contexts.
    return null;
  }
}
const channel = syncChannel();
let current: Status = {
  count: 0,
  total: 0,
  missing: 0,
  full: false,
  phase: 'idle',
  online: navigator.onLine,
  loading: Boolean(stored(preferenceKey)),
  signedOut: Boolean(stored(logout)),
};
let active: AbortController | null;
let records: Records | null;
let pending: Promise<void>;
let identity: Identity | null;
let generation = 0;
let modeTimer: ReturnType<typeof setTimeout> | undefined;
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
    const settings = JSON.parse(stored(preferenceKey) || 'null');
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
    if (restorable(data, preference.account)) {
      install(data);
      if (preference.photos && permitted(data.meta)) {
        const keys = new Set(
          (await (await caches.open(photoCache)).keys()).map((r) => new URL(r.url).pathname),
        );
        if (version !== generation) return;
        const inventory = data.photos?.items || [];
        // Only restore uses the last run's 404s. A new sync always tries uncached URLs.
        const missing = new Set(data.meta.missingPhotoKeys);
        const items = downloadable(inventory).filter((item) => !missing.has(keyFor(item)));
        const count = items.filter((item) => keys.has(keyFor(item))).length;
        publish({
          count,
          total: items.length,
          missing: inventory.length - items.length,
          phase: data.photos && count === items.length ? 'ready' : 'paused',
        });
      } else publish({ phase: 'ready' });
    }
  } catch {
    if (version === generation) publish({ phase: 'error' });
  } finally {
    if (version === generation) publish({ loading: false, preference: preferenceFor() });
  }
}

// A reload can interrupt the IndexedDB transaction after the logout marker
// is written. Resume the same idempotent cleanup even without a network.
if (current.signedOut) configure(null, null, 'logout');
else restore();

// Both settings surfaces share the selection, even if the popover closes mid-click.
export function selectDownloadMode(account: string, mode: Mode) {
  const saved = current.preference;
  if (!saved || saved.account !== account || current.signedOut) return;
  clearTimeout(modeTimer);
  if (saved.photos === (mode === 'photos')) {
    publish({ pendingMode: undefined });
    return;
  }
  publish({ pendingMode: mode });
  modeTimer = setTimeout(() => {
    if (preferenceFor()?.account !== account) {
      publish({ pendingMode: undefined });
      return;
    }
    void configure(account, mode);
  }, 300);
}

function cancel() {
  clearTimeout(modeTimer);
  generation++;
  active?.abort();
}

export async function configure(
  account: string | null,
  mode: Mode | null,
  reason: 'settings' | 'logout' | 'session-change' = 'settings',
) {
  const signOut = reason === 'logout';
  const retainCatalog = reason !== 'settings';
  const settings = mode && account ? { account, photos: mode === 'photos' } : null;
  try {
    if (settings) localStorage.setItem(preferenceKey, JSON.stringify(settings));
    else localStorage.removeItem(preferenceKey);
    if (signOut) localStorage.setItem(logout, 'pending');
  } catch (error) {
    if (settings) {
      clearTimeout(modeTimer);
      publish({ pendingMode: undefined });
      return failure(error);
    }
    // Continue clearing memory and IndexedDB even if preferences are blocked.
  }
  cancel();
  const version = generation;
  const keep = settings && records?.meta.account === account;
  // Data only still uses the inventory for online images. Drop the cached files
  // without tearing down the catalog reader or refetching already saved records.
  const dataReady =
    keep &&
    !settings.photos &&
    (!navigator.onLine || ['ready', 'photos', 'incomplete'].includes(current.phase));
  if (!keep) records = null;
  publish({
    pendingMode: undefined,
    preference: settings,
    loading: false,
    phase: !settings ? 'idle' : dataReady ? 'ready' : 'records',
    count: 0,
    total: 0,
    missing: 0,
    signedOut: signOut || current.signedOut,
    ...(!keep && { read: null, meta: null, full: false }),
  });
  if (signOut) identity = null;
  if (settings && !dataReady && !navigator.onLine) publish({ phase: 'paused' });
  try {
    await lock(async () => {
      if (!settings) {
        await transact({
          meta: null,
          collections: null,
          wishlist: null,
          ...(!retainCatalog && { catalog: null, photos: null }),
        });
      }
      if (!retainCatalog && !settings?.photos) await caches.delete(photoCache);
    });
    if (version !== generation) return;
    if (settings && !dataReady) {
      navigator.storage?.persist?.().catch(() => {});
      sync();
    }
  } catch (error) {
    if (version === generation) failure(error);
  }
}

export function allowLogin() {
  if (stored(logout)) localStorage.removeItem(logout);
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
    configure(null, null, 'session-change');
    return;
  }
  if (!session.catalog.full && current.full) restrict();
  if (current.phase !== 'storage' && previous?.scope !== identity.scope) sync();
}

export function restrict() {
  cancel();
  if (current.pendingMode) publish({ pendingMode: undefined });
  if (!records) return;
  const meta = { ...records.meta, full: false };
  install({ ...records, meta });
  lock(async () => {
    // Another tab can switch accounts or renew access while we wait for the lock.
    const saved = (await transact()).meta;
    if (saved?.account === meta.account && saved.time === meta.time) await transact({ meta });
  }).catch(failure);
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
    const inventory = data.photos.items;
    const { complete, missingKeys } = await syncPhotos(inventory, signal, (count, total) => {
      if (!signal.aborted) publish({ count, total, missing: inventory.length - total });
    });
    signal.throwIfAborted();
    if (missingKeys.length) {
      const meta = { ...data.meta, missingPhotoKeys: missingKeys };
      await transact({ meta });
      signal.throwIfAborted();
      data.meta = meta;
      publish({ meta });
    }
    publish({ phase: complete ? 'ready' : 'incomplete' });
    channel?.postMessage('records');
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
    const latest = preferenceFor();
    if (latest?.account !== settings.account || latest.photos !== settings.photos || stored(logout)) return;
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
  if (event.key === null || event.key === preferenceKey || event.key === logout) {
    cancel();
    window.location.reload();
  }
});
channel?.addEventListener('message', (event) => {
  if (event.data === 'records' && !active && preferenceFor()?.account === identity?.account) restore();
});
