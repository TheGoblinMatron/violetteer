import { canDeletePhoto } from './auth-helpers.ts';
import type { Plant, Prisma } from '@prisma/client';
import { nameReviewSelect } from './catalogNames.ts';
import { PHOTO_SOURCES } from './photo-constants.ts';

// Imported rows have no contribution workflow. Unknown states stay unpublished.
export const publishedPlant = {
  OR: [{ contributionStatus: null }, { contributionStatus: 'approved' }],
};

const identity = { id: true, name: true, regNum: true };
const mvl = {
  hybridizer: true,
  habit: true,
  regDate: true,
  blossom: true,
  foliage: true,
  altReg: true,
  vintage: true,
  engTrans: true,
  alias: true,
  lineage: true,
};

type EditableFields = Partial<Pick<Plant, 'name' | 'regNum' | keyof typeof mvl>>;

export function editableFields(body: Record<string, unknown>): EditableFields {
  const fields = ['name', 'regNum', ...Object.keys(mvl)];
  return Object.fromEntries(fields.filter((key) => key in body).map((key) => [key, body[key]]));
}

// PlantPhoto.USER is a catalog contribution with display permission, distinct
// from a grower's private records. Never infer visibility from uploader role,
// primary-photo status or the absence of a known source.
const community = { pending: false, source: PHOTO_SOURCES.USER, userId: { not: null } };
const official = { source: { in: [PHOTO_SOURCES.ARCHIVE, PHOTO_SOURCES.AVSA_SEEDED] } };
const thumbnail = {
  id: true,
  source: true,
  imageUrl: true,
  thumbnailUrl: true,
  photographerName: true,
};

export function catalogPhotos(full: boolean) {
  return {
    where: full ? { OR: [community, official] } : community,
    select: { ...thumbnail, caption: true, uploadedAt: true, userId: true } as const,
    orderBy: { uploadedAt: 'desc' as const },
  };
}

// Only the permission, never the uploader's account ID, belongs in the gallery.
type GalleryRow = Prisma.PlantPhotoGetPayload<{ select: ReturnType<typeof catalogPhotos>['select'] }>;
export function galleryFor(user: Parameters<typeof canDeletePhoto>[0], rows: GalleryRow[]) {
  return rows.map(({ userId, ...photo }) => ({
    ...photo,
    canDelete: canDeletePhoto(user, { userId, source: photo.source }),
  }));
}

export const reviewSelect = {
  id: true,
  userName: true,
  rating: true,
  title: true,
  content: true,
  createdAt: true,
};

// Explicit selects prevent new columns, generated descriptions, provenance,
// and photo FKs from leaking through a spread or nested include.
export function catalogSelect(full: boolean, detail = false) {
  if (!full) return identity;
  const photos = catalogPhotos(full);
  return {
    ...identity,
    ...mvl,
    description: true,
    primaryPhoto: { where: photos.where, select: thumbnail },
    ...(detail && {
      collectionCount: true,
      extinctionStatus: true,
      reviews: { select: reviewSelect, orderBy: { createdAt: 'desc' as const } },
      plantTags: { select: { id: true, source: true, tag: true } },
    }),
  };
}

// Read the conversion keys only inside the API. catalogResult removes them
// before returning any identity, including nested collection responses.
export function catalogReadSelect(full: boolean, detail = false) {
  return {
    ...catalogSelect(full, detail),
    recNum: true,
    alias: true,
    ...(full && { nameReviews: nameReviewSelect }),
  };
}

export function userPlantInclude(full: boolean) {
  return { catalogPlant: { where: publishedPlant, select: catalogReadSelect(full) } };
}

export function listInclude(userId: string, full: boolean) {
  return {
    listPlants: {
      where: { userPlant: { userId } },
      include: { userPlant: { include: userPlantInclude(full) } },
    },
  };
}
