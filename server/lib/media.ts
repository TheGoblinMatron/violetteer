import { processImage } from './imageQueue.ts';
import { photoLimits } from '../../shared/limits.ts';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import sharp, { type ResizeOptions } from 'sharp';
import type { PlantPhoto } from '@prisma/client';
import { blobs, photoKey } from './blob.ts';
import { databaseUrl } from '../../prisma/database-url.ts';

export const useLocalMedia =
  process.env.NODE_ENV !== 'production' &&
  !(process.env.NODE_ENV === 'test' && process.env.AZURE_STORAGE_ACCOUNT);

// Share files outside Vite's root across worktrees using the same database.
// Credentials and connection tuning can differ without changing the target.
function mediaDirectory(kind: 'avatars' | 'photos') {
  if (!databaseUrl) throw new Error('DATABASE_URL is required for local media');
  const url = new URL(databaseUrl);
  const target = [
    url.searchParams.get('host') || url.hostname,
    url.port || '5432',
    url.pathname,
    url.searchParams.get('schema') || 'public',
  ];
  const directory = createHash('sha256').update(JSON.stringify(target)).digest('hex');
  return join(homedir(), '.violetteer', kind, directory);
}

export function localAvatarPath(userId: string) {
  return join(mediaDirectory('avatars'), createHash('sha256').update(userId).digest('hex') + '.webp');
}

export async function deleteAvatar(userId: string) {
  if (useLocalMedia) await rm(localAvatarPath(userId), { force: true });
  else await blobs.remove(`avatars/${userId}.webp`);
}

export function localPhotoPath(key: string) {
  if (!useLocalMedia || !photoKey.test(key)) throw new Error('Invalid local photo key');
  return join(mediaDirectory('photos'), key);
}

export class InvalidImageError extends Error {}

async function optimizeImage(buffer: Buffer, options: ResizeOptions & { quality?: number }) {
  const { width, height, fit = 'cover', quality = 80 } = options;

  const decoded = sharp(buffer, { limitInputPixels: photoLimits.maxPixels });
  const info = await decoded.metadata().catch((cause) => {
    throw new InvalidImageError('Invalid image', { cause });
  });
  if (!['jpeg', 'png', 'webp'].includes(info.format) || (info.pages ?? 1) > 1)
    throw new InvalidImageError('Unsupported image format');
  let processed = decoded.autoOrient();

  if (width || height) {
    processed = processed.resize({
      width,
      height,
      fit,
      // 'attention' focuses on the most interesting part of the image
      withoutEnlargement: fit === 'inside',
      position: fit === 'cover' ? 'attention' : undefined,
    });
  }

  // Convert to WebP for ~25-35% smaller files than JPEG at same quality
  processed = processed.webp({ quality });

  return processed.toBuffer().catch((cause) => {
    throw new InvalidImageError('Cannot process image', { cause });
  });
}

async function uploadSingleImage(buffer: Buffer, key: string, options: ResizeOptions & { quality?: number }) {
  return storeImage(await processImage(() => optimizeImage(buffer, options)), key);
}

async function storeImage(optimizedBuffer: Buffer, key: string) {
  if (useLocalMedia) {
    const path = localPhotoPath(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, optimizedBuffer, { mode: 0o600, flag: 'wx' });
  } else {
    await blobs.put(key, optimizedBuffer);
  }
  return `/api/media/${key}`;
}

export async function prepareImageVersions(buffer: Buffer) {
  return processImage(async () => {
    const main = await optimizeImage(buffer, {
      width: photoLimits.maxEdge,
      height: photoLimits.maxEdge,
      fit: 'inside',
      quality: 80,
    });
    const thumb = await optimizeImage(buffer, { width: 300, height: 300, fit: 'cover', quality: 70 });
    return { main, thumb, storedBytes: main.length + thumb.length };
  });
}

// Use a fresh base key for each upload. Let both writes settle before
// compensating a partial failure so a late write cannot recreate an orphan.
export async function uploadImageVersions(
  versions: Awaited<ReturnType<typeof prepareImageVersions>>,
  baseKey: string,
) {
  const [main, thumb] = await Promise.allSettled([
    storeImage(versions.main, `${baseKey}-main.webp`),
    storeImage(versions.thumb, `${baseKey}-thumb.webp`),
  ]);

  if (main.status === 'rejected') {
    if (thumb.status === 'fulfilled') await removeDerivative(`${baseKey}-thumb.webp`);
    throw main.reason;
  }
  if (thumb.status === 'rejected') {
    await removeDerivative(`${baseKey}-main.webp`);
    throw thumb.reason;
  }
  return { main: main.value, thumb: thumb.value, storedBytes: versions.storedBytes };
}

/**
 * Upload a single square avatar image
 *
 * @param {Buffer} buffer - Original image buffer from multer
 * @param {string} userId - User ID for the filename
 * @returns {Promise<string>} URL of the uploaded avatar
 */
export async function uploadAvatar(buffer: Buffer, userId: string) {
  const options = { width: 200, height: 200, fit: 'cover', quality: 80 } as const;
  if (!useLocalMedia) return uploadSingleImage(buffer, `avatars/${userId}.webp`, options);

  const image = await processImage(() => optimizeImage(buffer, options));
  await mkdir(mediaDirectory('avatars'), { recursive: true, mode: 0o700 });
  // Replace atomically and refresh the browser's image src even on repeat uploads.
  const version = randomUUID();
  const temporary = join(mediaDirectory('avatars'), version);
  await writeFile(temporary, image, { mode: 0o600 });
  await rename(temporary, localAvatarPath(userId));
  return `/api/local-avatars/${encodeURIComponent(userId)}/${version}.webp`;
}

// A backfilled thumbnail can have its own UUID. Only use stored references
// to generated derivatives in this plant's namespace, never arbitrary paths.
export async function deletePhotoFiles(
  photo: Pick<PlantPhoto, 'plantId' | 'source' | 'imageUrl' | 'thumbnailUrl'>,
  retained: ReadonlySet<string>,
) {
  const prefix = photo.source === 'USER' ? 'user-photos' : 'archive-photos';
  const keys = new Set<string>();
  for (const url of [photo.thumbnailUrl, photo.imageUrl]) {
    if (!url || retained.has(url)) continue;
    const key = getKeyFromUrl(url);
    if (key && photoKey.test(key) && key.startsWith(`${prefix}/${photo.plantId}/`)) keys.add(key);
  }

  // Delete the thumbnail first so the full image survives a failed first
  // step. Both operations tolerate missing objects on retry.
  for (const key of keys) await removeDerivative(key);
}

async function removeDerivative(key: string) {
  if (useLocalMedia) await rm(localPhotoPath(key), { force: true });
  else await blobs.remove(key);
}

function getKeyFromUrl(url: string) {
  return url.startsWith('/api/media/') ? url.slice('/api/media/'.length) : null;
}

export async function measurePhoto(photo: Pick<PlantPhoto, 'imageUrl' | 'thumbnailUrl'>) {
  let total = 0;
  for (const url of new Set([photo.imageUrl, photo.thumbnailUrl])) {
    if (url === null) continue;
    const key = getKeyFromUrl(url);
    if (!key || !photoKey.test(key)) return null;
    const size = useLocalMedia
      ? await stat(localPhotoPath(key)).then(
          (file) => file.size,
          (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return null;
            throw error;
          },
        )
      : await blobs.size(key);
    if (!size) return null;
    total += size;
  }
  return total;
}

export async function checkThumbnail(
  photo: { imageUrl: string; thumbnailUrl?: string | null; source: string; plantId: number },
  apply: boolean,
): Promise<
  { status: 'ready' | 'missing' | 'unavailable'; url?: never } | { status: 'generated'; url: string }
> {
  const original = getKeyFromUrl(photo.imageUrl);
  const thumbnail = photo.thumbnailUrl && getKeyFromUrl(photo.thumbnailUrl);
  const exists = (key: string | null) => key && photoKey.test(key) && blobs.exists(key);
  if (thumbnail && thumbnail !== original && (await exists(thumbnail))) return { status: 'ready' };
  if (!original || !(await exists(original))) return { status: 'unavailable' };
  if (!apply) return { status: 'missing' };
  const body = await blobs.read(original);
  if (!body) return { status: 'unavailable' };
  const prefix = photo.source === 'USER' ? 'user-photos' : 'archive-photos';
  const key = prefix + '/' + photo.plantId + '/' + randomUUID() + '-thumb.webp';
  const url = await uploadSingleImage(body, key, {
    width: 300,
    height: 300,
    fit: 'cover',
    quality: 70,
  });
  return { status: 'generated', url };
}
