import { photoLimits, rateLimits } from '../../shared/limits.ts';
import { publishedPlant } from './catalog.ts';
import type { Prisma, PrismaClient } from '@prisma/client';
import { catalogAccess } from './auth-helpers.ts';

const submissions = rateLimits.photoSubmissions;

export class PhotoLimitError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}

type Store = {
  source: 'USER' | 'ARCHIVE';
  userId: string;
};

export async function photoUsage(db: Prisma.TransactionClient, store: Store) {
  const archive = store.source === 'ARCHIVE';
  const tier = archive ? 'archive' : (await catalogAccess(db, store.userId)).full ? 'full' : 'free';
  const limits = photoLimits[tier];
  const totals = await db.plantPhoto.aggregate({
    where: archive ? { source: 'ARCHIVE' } : { source: 'USER', userId: store.userId },
    _count: { _all: true, storedBytes: true },
    _sum: { storedBytes: true },
  });
  const photos = totals._count._all;
  const unmeasured = photos - totals._count.storedBytes;
  // Reserve space conservatively until the legacy inventory has been measured.
  const bytes = (totals._sum.storedBytes ?? 0) + unmeasured * photoLimits.uploadBytes;
  const ratio = Math.max(bytes / limits.bytes, photos / limits.photos);
  return {
    photos,
    bytes,
    unmeasured,
    maxBytes: limits.bytes,
    maxPhotos: limits.photos,
    daily: tier === 'archive' ? null : submissions[tier],
    warning: ratio >= photoLimits.warning,
    full: ratio >= 1,
  };
}

function checkCapacity(usage: Awaited<ReturnType<typeof photoUsage>>, incoming: number) {
  if (usage.full || usage.bytes + incoming > usage.maxBytes)
    throw new PhotoLimitError('Photo storage limit reached. Remove photos or choose a smaller image.');
}

// Serialize the final aggregate and insert across all server instances. Never hold
// the lock during image processing or remote storage operations.
export async function chargePhoto(tx: Prisma.TransactionClient, store: Store, bytes: number) {
  const archive = store.source === 'ARCHIVE';
  const key = archive ? 'archive' : 'photos:' + store.userId;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  const uploads = await checkUpload(tx, store, bytes);
  if (uploads) await tx.user.update({ where: { id: store.userId }, data: { photoUploads: uploads } });
}

// Preflight before encoding and check again under the transaction lock.
export async function checkUpload(tx: Prisma.TransactionClient, store: Store, bytes = 0) {
  const usage = await photoUsage(tx, store);
  checkCapacity(usage, bytes);
  if (store.source === 'ARCHIVE') return;
  const account = await tx.user.findUniqueOrThrow({
    where: { id: store.userId },
    select: { verifiedAt: true, photoUploads: true },
  });
  const now = new Date();
  const recent = account.photoUploads.filter((time) => +time > +now - submissions.windowMs);

  if (!account.verifiedAt || +account.verifiedAt > +now - submissions.windowMs) {
    if (recent.length >= submissions.firstDay)
      throw new PhotoLimitError(
        `You can submit ${submissions.firstDay} photos in the first ${submissions.windowMs / 3_600_000} hours after verification.`,
        429,
      );
  }
  if (usage.daily !== null && recent.length >= usage.daily)
    throw new PhotoLimitError('Daily photo limit reached. Try again later.', 429);
  return [...recent, now];
}

export async function approvePhoto(db: PrismaClient, id: number) {
  return db.$transaction(async (tx) => {
    const photo = await tx.plantPhoto.findFirst({
      where: { id, pending: true, source: 'USER', plant: publishedPlant },
      select: { plantId: true },
    });
    if (!photo) return false;
    const updated = await tx.plantPhoto.updateMany({
      where: { id, pending: true },
      data: { pending: false },
    });
    if (!updated.count) return false;
    await tx.plant.updateMany({
      where: { id: photo.plantId, primaryPhotoId: null },
      data: { primaryPhotoId: id },
    });
    return true;
  });
}
