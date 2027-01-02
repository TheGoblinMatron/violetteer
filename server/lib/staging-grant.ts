import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';

export async function issueStagingGrant(db: PrismaClient, userId: string, env: NodeJS.ProcessEnv) {
  if (env.DEPLOY_ENV !== 'staging' || !env.STAGING_CATALOG_HASHES || !env.STAGING_CATALOG_GRANTOR) return;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true },
  });
  if (!user?.emailVerified) return;
  const digest = createHash('sha256').update(user.email.trim().toLowerCase()).digest('hex');
  if (!env.STAGING_CATALOG_HASHES.split(',').includes(digest)) return;
  await db.$transaction(async (tx) => {
    // Serialize simultaneous sign-ins. Expired and revoked grants stay final.
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM "User" WHERE id=${userId} AND email=${user.email} AND "emailVerified" FOR UPDATE`;
    if (!rows.length) return;
    const source = 'staging-preview';
    if (await tx.catalogGrant.findFirst({ where: { userId, source } })) return;
    const startsAt = new Date();
    const expiresAt = new Date(startsAt);
    expiresAt.setUTCFullYear(startsAt.getUTCFullYear() + 1);
    await tx.catalogGrant.create({
      data: {
        userId,
        source,
        startsAt,
        expiresAt,
        grantedBy: env.STAGING_CATALOG_GRANTOR!,
        reason: 'Violetteer staging catalog testing',
      },
    });
  });
}
