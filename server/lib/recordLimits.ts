import type { Prisma, PrismaClient } from '@prisma/client';
import { recordLimits, rateLimits } from '../../shared/limits.ts';
import { catalogAccess } from './auth-helpers.ts';

export class RecordLimitError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
  }
}

// Check only new records. Existing memberships, updates and removals must
// still work after a downgrade. The lock spans both count and insert.
export function createPersonalRecord<T>(
  db: PrismaClient,
  userId: string,
  create: (
    tx: Prisma.TransactionClient,
    check: (kind: keyof typeof recordLimits.free | 'reviews') => Promise<void>,
  ) => Promise<T>,
) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'records:' + userId},0))`;
    return create(tx, async (kind) => {
      const tier = (await catalogAccess(tx, userId)).full ? 'full' : 'free';
      if (kind === 'reviews') {
        const { reviewSubmissions } = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { reviewSubmissions: true },
        });
        const now = new Date();
        const recent = reviewSubmissions.filter((time) => +time > +now - rateLimits.reviews.windowMs);
        if (recent.length >= rateLimits.reviews[tier])
          throw new RecordLimitError('Daily review limit reached. Please try again later.', 429);
        await tx.user.update({ where: { id: userId }, data: { reviewSubmissions: [...recent, now] } });
        return;
      }
      const limit = recordLimits[tier][kind];
      const count =
        kind === 'plants'
          ? await tx.userPlant.count({ where: { userId } })
          : kind === 'collections'
            ? await tx.list.count({ where: { userId, name: { not: 'Wishlist' } } })
            : await tx.listPlant.count({ where: { list: { userId } } });
      if (count >= limit)
        throw new RecordLimitError(
          `Your account allows ${limit} ${kind}. Remove an existing entry to add another.`,
        );
    });
  });
}
