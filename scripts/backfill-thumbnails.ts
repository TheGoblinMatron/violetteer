import { prisma } from '../server/lib/prisma.ts';
import { checkThumbnail, measurePhoto } from '../server/lib/media.ts';
import { publishedPlant, catalogPhotos } from '../server/lib/catalog.ts';

const apply = process.argv.includes('--apply');
if (!process.env.AZURE_STORAGE_ACCOUNT || !process.env.IDENTITY_ENDPOINT)
  throw new Error('Run inside the Azure environment');
const totals = { ready: 0, missing: 0, unavailable: 0, generated: 0, changed: 0 };
try {
  const rows = await prisma.plant.findMany({
    where: { ...publishedPlant, primaryPhotoId: { not: null } },
    select: {
      primaryPhoto: {
        where: catalogPhotos(true).where,
        select: {
          id: true,
          imageUrl: true,
          thumbnailUrl: true,
          plantId: true,
          source: true,
        },
      },
    },
  });
  for (const { primaryPhoto: photo } of rows) {
    if (!photo) continue;
    const { status, url } = await checkThumbnail(photo, apply);
    if (url) {
      const { count } = await prisma.plantPhoto.updateMany({
        where: { ...photo, primaryFor: { is: { id: photo.plantId, ...publishedPlant } } },
        data: { thumbnailUrl: url, storedBytes: await measurePhoto({ ...photo, thumbnailUrl: url }) },
      });
      if (!count) {
        totals.changed++;
        continue;
      }
    }
    totals[status]++;
  }
  console.log(apply ? 'Backfill' : 'Dry run', totals);
} finally {
  await prisma.$disconnect();
}
