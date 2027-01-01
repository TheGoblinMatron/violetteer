// Hosted previews use a dedicated private R2 bucket. Keep the legacy Spaces
// path for local development only. Never store expiring signed URLs in Postgres.
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import process from 'node:process';
import sharp, { type ResizeOptions } from 'sharp';

export const usesR2 = Boolean(process.env.R2_BUCKET);
const bucket = process.env.R2_BUCKET || process.env.DO_SPACES_BUCKET;
export const storageConfigured = Boolean(
  bucket && (!usesR2 || (process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY)),
);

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

/**
 * Upload a single processed image to Spaces
 * @private
 */
async function uploadSingleImage(
  buffer: Buffer,
  key: string,
  options: ResizeOptions & { quality?: number } = {},
) {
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

  const optimizedBuffer = await processed.toBuffer();

  // Upload to Spaces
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
  const key = `avatars/${userId}.webp`;
  return uploadSingleImage(buffer, key, {
    width: 200,
    height: 200,
    fit: 'cover',
    quality: 80,
  });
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
