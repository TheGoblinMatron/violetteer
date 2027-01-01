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

export async function syncPhotos(
  items: (PhotoKey & { thumbnailUrl: string | null })[],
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
  const needed = new Set(items.filter((p) => p.thumbnailUrl).map(keyFor));
  const queue: (typeof items)[number][] = [];
  let saved = 0;
  for (const request of await cache.keys()) {
    signal.throwIfAborted();
    const key = new URL(request.url).pathname;
    if (needed.delete(key)) saved++;
    else await cache.delete(request);
  }
  progress(saved, items.length);
  for (const photo of items) if (needed.has(keyFor(photo))) queue.push(photo);
  async function worker() {
    while (queue.length) {
      signal.throwIfAborted();
      const photo = queue.pop();
      if (!photo?.thumbnailUrl) continue;
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch(photo.thumbnailUrl, {
          signal,
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (response.ok && response.headers.get('content-type')?.startsWith('image/')) {
          signal.throwIfAborted();
          await cache.put(keyFor(photo), response);
          progress(++saved, items.length);
          break;
        }
        if (response.status < 500 || attempt === 2) break;
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
  }
  // Wait for in-flight cache writes before handing the lock to cleanup.
  let failed;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      try {
        await worker();
      } catch (error) {
        failed ??= error;
        queue.length = 0;
      }
    }),
  );
  if (failed) throw failed;
  progress(saved, items.length);
  return saved === items.length;
}
