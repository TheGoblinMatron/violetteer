// Hosted previews use a dedicated private R2 bucket. Keep the legacy Spaces
// path for local development only. Never store expiring signed URLs in Postgres.
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import sharp, { type ResizeOptions } from 'sharp';
import { databaseUrl } from '../../prisma/database-url.ts';

export const usesR2 = Boolean(process.env.R2_BUCKET);
const bucket = process.env.R2_BUCKET || process.env.DO_SPACES_BUCKET;
export const storageConfigured = Boolean(
  bucket && (!usesR2 || (process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY)),
);

export const useLocalAvatars = process.env.NODE_ENV !== 'production' && !bucket;

// Share files outside Vite's root across worktrees using the same database.
// Credentials and connection tuning can differ without changing the target.
function avatarDirectory() {
  if (!databaseUrl) throw new Error('DATABASE_URL is required for local avatars');
  const url = new URL(databaseUrl);
  const target = [
    url.searchParams.get('host') || url.hostname,
    url.port || '5432',
    url.pathname,
    url.searchParams.get('schema') || 'public',
  ];
  const directory = createHash('sha256').update(JSON.stringify(target)).digest('hex');
  return join(homedir(), '.violetteer', 'avatars', directory);
}

export function localAvatarPath(userId: string) {
  return join(avatarDirectory(), createHash('sha256').update(userId).digest('hex') + '.webp');
}

export async function deleteAvatar(userId: string) {
  if (useLocalAvatars) await rm(localAvatarPath(userId), { force: true });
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

export function validMediaKey(key: string | null) {
  // No generic bucket access or original/archive source documents.
  return (
    usesR2 &&
    key !== null &&
    /^(?:avatars\/[a-zA-Z0-9_-]+|(?:archive|user)-photos\/\d+\/[a-f0-9-]+-(?:main|thumb))\.webp$/.test(key)
  );
}

async function optimizeImage(buffer: Buffer, options: ResizeOptions & { quality?: number }) {
  const { width, height, fit = 'cover', quality = 80 } = options;

  // Process with Sharp
  let processed = sharp(buffer, { limitInputPixels: 50_000_000 });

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

  return processed.toBuffer();
}

async function uploadSingleImage(buffer: Buffer, key: string, options: ResizeOptions & { quality?: number }) {
  const optimizedBuffer = await optimizeImage(buffer, options);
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
  if (!useLocalAvatars) return uploadSingleImage(buffer, `avatars/${userId}.webp`, options);

  const image = await optimizeImage(buffer, options);
  await mkdir(avatarDirectory(), { recursive: true, mode: 0o700 });
  // Replace atomically and refresh the browser's image src even on repeat uploads.
  const version = randomUUID();
  const temporary = join(avatarDirectory(), version);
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

/**
 * Delete both main and thumbnail versions of an image
 *
 * @param {string} baseKey - Base path without suffix (e.g., 'catalog/123-b')
 */
export async function deleteImageVersions(baseKey: string) {
  await Promise.all([deleteImage(`${baseKey}-main.webp`), deleteImage(`${baseKey}-thumb.webp`)]);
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
  const cdnUrl = usesR2 ? '/api/media' : process.env.DO_SPACES_CDN_URL;
  if (cdnUrl && url.startsWith(cdnUrl)) {
    return url.slice(cdnUrl.length + 1); // +1 for the trailing slash
  }
  return null;
}
