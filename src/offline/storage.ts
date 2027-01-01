import { thumbnailDownloader } from './thumbnailDownload.ts';
import type { PhotoKey, Records } from '../../shared/offline.ts';
export const photoCache = 'violetteer-thumbnails-v1';
export const keyFor = (photo: PhotoKey) => '/offline-photo/' + photo.publicId + '/' + photo.version;

let connection: Promise<IDBDatabase> | undefined;
async function open() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('violetteer-offline', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('datasets');
      request.onerror = () => {
        connection = undefined;
        reject(request.error);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = undefined;
        };
        db.onclose = () => {
          connection = undefined;
        };
        resolve(db);
      };
    });
  }
  return connection;
}

// All changed datasets and the corresponding validators become visible together.
export async function transact(changes?: { [K in keyof Records]?: Records[K] | null }): Promise<
  Partial<Records>
> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('datasets', changes ? 'readwrite' : 'readonly');
    const table = tx.objectStore('datasets');
    const result: Partial<Records> = {};
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
    if (changes) {
      try {
        for (const [key, value] of Object.entries(changes)) {
          if (value == null) table.delete(key);
          else table.put(value, key);
        }
      } catch (error) {
        // A synchronous put failure leaves earlier requests eligible to commit.
        tx.abort();
        reject(error);
      }
    } else {
      for (const key of ['catalog', 'collections', 'wishlist', 'photos', 'meta'] as const) {
        const request = table.get(key);
        request.onsuccess = () => {
          result[key] = request.result;
        };
      }
    }
  });
}

type ListingPhoto = PhotoKey & { thumbnailUrl: string | null };

export function downloadable(items: ListingPhoto[]) {
  return items.filter((item): item is ListingPhoto & { thumbnailUrl: string } => Boolean(item.thumbnailUrl));
}

export async function syncPhotos(
  inventory: ListingPhoto[],
  signal: AbortSignal,
  progress: (saved: number, total: number) => void,
  store: {
    open: (name: string) => Promise<{
      keys: () => Promise<readonly Request[]>;
      delete: (req: Request) => Promise<boolean>;
      put: (path: string, response: Response) => Promise<void>;
    }>;
  } = caches,
) {
  const cache = await store.open(photoCache);
  const items = downloadable(inventory);
  const needed = new Set(items.map(keyFor));
  const queue: (typeof items)[number][] = [];
  const missingKeys: string[] = [];
  let saved = 0;
  for (const request of await cache.keys()) {
    signal.throwIfAborted();
    const key = new URL(request.url).pathname;
    if (needed.delete(key)) saved++;
    else await cache.delete(request);
  }
  progress(saved, items.length - missingKeys.length);
  for (const photo of items) if (needed.has(keyFor(photo))) queue.push(photo);
  const failure = new AbortController();
  const download = thumbnailDownloader(AbortSignal.any([signal, failure.signal]));
  async function worker() {
    while (queue.length) {
      signal.throwIfAborted();
      const photo = queue.pop();
      if (!photo) return;
      const response = await download(photo.thumbnailUrl);
      signal.throwIfAborted();
      if (response === 'missing') {
        missingKeys.push(keyFor(photo));
        continue;
      }
      if (!response) continue;
      await cache.put(keyFor(photo), response);
      saved++;
      if (saved < 10 || saved % 25 === 0) progress(saved, items.length - missingKeys.length);
    }
  }
  // Wait for in-flight cache writes before handing the lock to cleanup.
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      try {
        await worker();
      } catch (error) {
        failure.abort(error);
        queue.length = 0;
      }
    }),
  );
  signal.throwIfAborted();
  failure.signal.throwIfAborted();
  progress(saved, items.length - missingKeys.length);
  return { complete: saved === items.length - missingKeys.length, missingKeys };
}
