import { prisma } from './lib/prisma.ts';
import { measurePhoto } from './lib/media.ts';

// Measure only managed files. The default dry run prints aggregate counts.
const apply = process.argv.includes('--apply');
const totals = { measured: 0, unavailable: 0, updated: 0 };
try {
  let after = 0;
  while (true) {
    const photos = await prisma.plantPhoto.findMany({
      where: { id: { gt: after }, storedBytes: null, source: { in: ['USER', 'ARCHIVE'] } },
      orderBy: { id: 'asc' },
      take: 100,
      select: { id: true, imageUrl: true, thumbnailUrl: true },
    });
    if (!photos.length) break;
    for (const photo of photos) {
      after = photo.id;
      const storedBytes = await measurePhoto(photo);
      if (storedBytes === null) {
        totals.unavailable++;
        continue;
      }
      totals.measured++;
      if (apply)
        totals.updated += (
          await prisma.plantPhoto.updateMany({
            where: { ...photo, storedBytes: null },
            data: { storedBytes },
          })
        ).count;
    }
  }
  console.log(apply ? 'Photo inventory' : 'Dry run', totals);
} finally {
  await prisma.$disconnect();
}
