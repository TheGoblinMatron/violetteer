import { prisma } from '../server/lib/prisma.ts';
import { checkThumbnail, storageConfigured } from '../server/lib/spaces.ts';
import { publishedPlant, catalogPhotos } from '../server/lib/catalog.ts';

const apply = process.argv.includes('--apply');
if (!storageConfigured) throw new Error('Configure the source bucket first');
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
        data: { thumbnailUrl: url },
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
