import type { Photo } from '../../shared/api.ts';
import type { Thumbnail } from '../../shared/offline.ts';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/useAuth.ts';
import { keyFor, photoCache } from './storage.ts';

export function useThumbnail(photo?: Photo | Thumbnail | null) {
  const { offline, fullCatalog } = useAuth();
  const [cached, setCached] = useState<{ key: string; url: string } | null>(null);
  const key =
    fullCatalog && offline.preference?.photos && photo && 'version' in photo && photo.thumbnailUrl
      ? keyFor(photo)
      : null;
  // Never reuse a revoked object URL after switching back to the same photo.
  if (cached && cached.key !== key) setCached(null);
  useEffect(() => {
    if (!key) return;
    let disposed = false;
    let url: string | undefined;
    const load = async () => {
      const response = await caches.match(key, { cacheName: photoCache });
      if (!response) return;
      const blob = await response.blob();
      if (disposed) return;
      url = URL.createObjectURL(blob);
      setCached({ key, url });
    };
    load().catch(() => {});
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key, offline.phase, offline.online]);
  if (key && key === cached?.key) return cached.url;
  return offline.online
    ? photo?.thumbnailUrl || (photo && 'imageUrl' in photo ? photo.imageUrl : null)
    : null;
}
