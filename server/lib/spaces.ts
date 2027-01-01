// Hosted previews use a dedicated private R2 bucket. Keep the legacy Spaces
// path for local development only. Never store expiring signed URLs in Postgres.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  S3Client,
  S3ServiceException,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import process from 'node:process';
import sharp, { type ResizeOptions } from 'sharp';
import type { PlantPhoto } from '@prisma/client';
import { databaseUrl } from '../../prisma/database-url.ts';

export const usesR2 = Boolean(process.env.R2_BUCKET);
const bucket = process.env.R2_BUCKET || process.env.DO_SPACES_BUCKET;
export const storageConfigured = Boolean(
  bucket && (!usesR2 || (process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY)),
);

export const useLocalMedia = process.env.NODE_ENV !== 'production' && !bucket;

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
  else if (storageConfigured) await deleteImage(`avatars/${userId}.webp`);
}

const s3Client = new S3Client(
  usesR2
    ? {
        endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        region: 'auto',
        requestChecksumCalculation: 'WHEN_REQUIRED',
        credentials: {
          accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '',
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '',
        },
      }
    : {
        endpoint: `https://${process.env.DO_SPACES_ENDPOINT}`,
        region: process.env.DO_SPACES_REGION,
        credentials: {
          accessKeyId: process.env.DO_SPACES_ACCESS_KEY ?? '',
          secretAccessKey: process.env.DO_SPACES_SECRET_KEY ?? '',
        },
      },
);

const photoKey = /^(?:archive|user)-photos\/\d+\/[a-f0-9-]+-(?:main|thumb)\.webp$/;

export function localPhotoPath(key: string) {
  if (!useLocalMedia || !photoKey.test(key)) throw new Error('Invalid local photo key');
  return join(mediaDirectory('photos'), key);
}

export function validMediaKey(key: string | null) {
  // No generic bucket access or original/archive source documents.
  return (
    key !== null &&
    (((usesR2 || useLocalMedia) && photoKey.test(key)) ||
      (usesR2 && /^avatars\/[a-zA-Z0-9_-]+\.webp$/.test(key)))
  );
}

export class InvalidImageError extends Error {}

async function optimizeImage(buffer: Buffer, options: ResizeOptions & { quality?: number }) {
  const { width, height, fit = 'cover', quality = 80 } = options;

  // Process with Sharp
  let processed = sharp(buffer, { limitInputPixels: 50_000_000 }).autoOrient();

  if (width || height) {
    processed = processed.resize({
      width,
      height,
      fit,
      // 'attention' focuses on the most interesting part of the image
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
  const optimizedBuffer = await optimizeImage(buffer, options);
  if (useLocalMedia) {
    const path = localPhotoPath(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, optimizedBuffer, { mode: 0o600, flag: 'wx' });
    return `/api/media/${key}`;
  }
  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: optimizedBuffer,
      ContentType: 'image/webp',
      ...(!usesR2 && { ACL: 'public-read' }),
      CacheControl: usesR2 ? 'private, no-store' : 'max-age=31536000',
    }),
  );

  return usesR2 ? `/api/media/${key}` : `${process.env.DO_SPACES_CDN_URL}/${key}`;
}

/**
 * Upload both main and thumbnail versions of an image
 *
 * @param {Buffer} buffer - Original image buffer from multer
 * @param {string} baseKey - Base path without suffix (e.g., 'catalog/123-b')
 * @returns {Promise<{ main: string, thumb: string }>} URLs for both versions
 *
 * @example
 * const urls = await uploadImageVersions(req.file.buffer, 'catalog/123-b');
 * // urls.main  = 'https://...cdn.../catalog/123-b-main.jpg'
 * // urls.thumb = 'https://...cdn.../catalog/123-b-thumb.jpg'
 */
export async function uploadImageVersions(buffer: Buffer, baseKey: string) {
  const [mainUrl, thumbUrl] = await Promise.all([
    // Main image: max 1024px wide, preserve aspect ratio
    uploadSingleImage(buffer, `${baseKey}-main.webp`, {
      width: 1024,
      fit: 'inside', // Preserves aspect ratio, fits within dimensions
      quality: 80,
    }),
    // Thumbnail: 300x300, cropped to fill square
    uploadSingleImage(buffer, `${baseKey}-thumb.webp`, {
      width: 300,
      height: 300,
      fit: 'cover', // Crops to fill the dimensions
      quality: 70,
    }),
  ]);

  return { main: mainUrl, thumb: thumbUrl };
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

  const image = await optimizeImage(buffer, options);
  await mkdir(mediaDirectory('avatars'), { recursive: true, mode: 0o700 });
  // Replace atomically and refresh the browser's image src even on repeat uploads.
  const version = randomUUID();
  const temporary = join(mediaDirectory('avatars'), version);
  await writeFile(temporary, image, { mode: 0o600 });
  await rename(temporary, localAvatarPath(userId));
  return `/api/local-avatars/${encodeURIComponent(userId)}/${version}.webp`;
}

/**
 * Delete a single image from Spaces
 *
 * @param {string} key - The object key (path) to delete
 */
export async function deleteImage(key: string) {
  try {
    await s3Client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
  } catch (error) {
    // Ignore "not found" errors - the image might already be deleted
    if (!(error instanceof Error) || error.name !== 'NoSuchKey') {
      throw error;
    }
  }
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
    if (!key) {
      if (url.startsWith('/api/media/')) throw new Error('Photo storage is unavailable');
      continue;
    }
    const upload = photoKey.test(key) && key.startsWith(`${prefix}/${photo.plantId}/`);
    const catalog =
      !usesR2 &&
      !useLocalMedia &&
      photo.source === 'AVSA_SEEDED' &&
      /^catalog\/\d+-[a-z]-(main|thumb)\.(webp|jpg)$/.test(key);
    if (upload || catalog) keys.add(key);
  }

  // Delete the thumbnail first so the full image survives a failed first
  // step. Both operations tolerate missing objects on retry.
  for (const key of keys) {
    if (useLocalMedia) await rm(localPhotoPath(key), { force: true });
    else if (storageConfigured) await deleteImage(key);
    else throw new Error('Photo storage is unavailable');
  }
}

/**
 * Extract the key from a full Spaces CDN URL
 * Useful for deletion when you only have the URL
 *
 * @param {string} url - Full CDN URL
 * @returns {string} The object key
 *
 * @example
 * const key = getKeyFromUrl('https://bucket.nyc3.cdn.digitaloceanspaces.com/avatars/123.jpg');
 * // returns 'avatars/123.jpg'
 */
export function getKeyFromUrl(url: string) {
  if (!url) return null;
  const cdnUrl = usesR2 || useLocalMedia ? '/api/media' : process.env.DO_SPACES_CDN_URL;
  if (cdnUrl && url.startsWith(cdnUrl + '/')) {
    return url.slice(cdnUrl.length + 1); // +1 for the trailing slash
  }
  return null;
}

// Backfill only objects in the configured bucket. Never fetch a URL from a row.
export async function checkThumbnail(
  photo: { imageUrl: string; thumbnailUrl?: string | null; source: string; plantId: number },
  apply: boolean,
): Promise<
  { status: 'ready' | 'missing' | 'unavailable'; url?: never } | { status: 'generated'; url: string }
> {
  const original = getKeyFromUrl(photo.imageUrl);
  const thumbnail = photo.thumbnailUrl && getKeyFromUrl(photo.thumbnailUrl);
  const allowed = (key: string) =>
    key &&
    !key.includes('..') &&
    (usesR2 ? validMediaKey(key) && !key.startsWith('avatars/') : /^[\w/-]+\.(webp|jpe?g|png)$/i.test(key));
  const exists = async (key: string) => {
    if (!allowed(key)) return false;
    try {
      await s3Client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return true;
    } catch (error) {
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) return false;
      throw error;
    }
  };
  if (thumbnail && thumbnail !== original && (await exists(thumbnail))) return { status: 'ready' };
  if (!original || !(await exists(original))) return { status: 'unavailable' };
  if (!apply) return { status: 'missing' };
  const { Body } = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: original }));
  const prefix = photo.source === 'USER' ? 'user-photos' : 'archive-photos';
  const key = prefix + '/' + photo.plantId + '/' + randomUUID() + '-thumb.webp';
  if (!Body) throw new Error('Empty source object');
  const url = await uploadSingleImage(Buffer.from(await Body.transformToByteArray()), key, {
    width: 300,
    height: 300,
    fit: 'cover',
    quality: 70,
  });
  return { status: 'generated', url };
}
