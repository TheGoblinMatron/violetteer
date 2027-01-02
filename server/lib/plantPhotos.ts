import { chargePhoto, checkUpload, checkCapacity } from './photoLimits.ts';
import { randomUUID } from 'node:crypto';
import type { PlantPhoto, PrismaClient } from '@prisma/client';
import { canDeletePhoto } from './auth-helpers.ts';
import { catalogPhotos, publishedPlant } from './catalog.ts';
import { deletePhotoFiles, prepareImageVersions, uploadImageVersions } from './media.ts';

type Contribution = { plantId: number; userId: string; caption: string | null } & (
  { source: 'USER' } | { source: 'ARCHIVE'; photographerName: string; attributionNote: string }
);

type StoredPhoto = Pick<PlantPhoto, 'plantId' | 'source' | 'imageUrl' | 'thumbnailUrl'>;

// Imported records can share files, including a thumbnail used as a main image.
// Also check for a committed row after an ambiguous database write failure.
async function removeUnsharedFiles(db: PrismaClient, photo: StoredPhoto, excludeId?: number) {
  const urls = [photo.imageUrl, ...(photo.thumbnailUrl ? [photo.thumbnailUrl] : [])];
  const shared = await db.plantPhoto.findMany({
    where: {
      ...(excludeId !== undefined && { id: { not: excludeId } }),
      OR: [{ imageUrl: { in: urls } }, { thumbnailUrl: { in: urls } }],
    },
    select: { imageUrl: true, thumbnailUrl: true },
  });
  const retained = new Set(
    shared.flatMap((row) => [row.imageUrl, row.thumbnailUrl]).filter((url) => url !== null),
  );
  await deletePhotoFiles(photo, retained);
}

export async function addPlantPhoto(db: PrismaClient, image: Buffer, input: Contribution) {
  const { plantId, source } = input;
  const where = { id: plantId, ...publishedPlant };
  if (!(await db.plant.findUnique({ where, select: { id: true } }))) return null;

  const { usage } = await checkUpload(db, input);
  const prefix = source === 'USER' ? 'user-photos' : 'archive-photos';
  const versions = await prepareImageVersions(image);
  checkCapacity(usage, versions.storedBytes);
  const urls = await uploadImageVersions(versions, `${prefix}/${plantId}/${randomUUID()}`);
  const data = {
    ...input,
    pending: source === 'USER',
    storedBytes: urls.storedBytes,
    imageUrl: urls.main,
    thumbnailUrl: urls.thumb,
  };
  try {
    return await db.$transaction(async (tx) => {
      await chargePhoto(tx, input, urls.storedBytes);
      const created = await tx.plantPhoto.create({ data, select: catalogPhotos(true).select });
      // Claim an empty cover atomically, including when two uploads race.
      if (source === 'ARCHIVE')
        await tx.plant.updateMany({
          where: { ...where, primaryPhotoId: null },
          data: { primaryPhotoId: created.id },
        });
      if (!(await tx.plant.findUnique({ where, select: { id: true } })))
        throw new Error('Plant no longer published');
      return created;
    });
  } catch (error) {
    await removeUnsharedFiles(db, data);
    throw error;
  }
}

export async function removePlantPhoto(
  db: PrismaClient,
  actor: Parameters<typeof canDeletePhoto>[0],
  id: number,
) {
  const photo = await db.plantPhoto.findUnique({
    where: { id },
    select: { id: true, plantId: true, userId: true, source: true, imageUrl: true, thumbnailUrl: true },
  });
  if (!photo) return 'missing';
  if (!canDeletePhoto(actor, photo)) return 'forbidden';

  // Keep the references for a retry until both storage operations succeed.
  await removeUnsharedFiles(db, photo, id);
  await db.plantPhoto.delete({ where: photo });
  return 'deleted';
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
