import { createHmac, createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { rateLimits } from '../../shared/limits.ts';

// Reserve before invoking either mail provider. Failed deliveries may still
// cost money. Suppressed requests retain Better Auth's generic response.
export async function reserveMail(db: PrismaClient, email: string, kind: 'verification' | 'reset') {
  const limits = rateLimits.mail;
  const secret = process.env.BETTER_AUTH_SECRET;
  // The local setup supports development without configured credentials.
  if (!secret && process.env.NODE_ENV === 'production') throw new Error('Mail budget key unavailable');
  const digest = secret ? createHmac('sha256', secret) : createHash('sha256');
  const recipient = digest.update(email.trim().toLowerCase()).digest('hex');
  const used = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('account-mail',0))`;
    const now = Date.now();
    await tx.mailAttempt.deleteMany({ where: { createdAt: { lte: new Date(now - limits.windowMs) } } });
    const total = await tx.mailAttempt.count();
    if (total >= limits.total) return 0;
    const recent = await tx.mailAttempt.count({
      where: { recipient, kind, createdAt: { gt: new Date(now - limits.recipientWindowMs) } },
    });
    if (recent >= limits.perKindPerRecipient) return 0;
    await tx.mailAttempt.create({ data: { recipient, kind, createdAt: new Date(now) } });
    return total + 1;
  });
  if (used === Math.ceil(limits.total * limits.warning) || used === limits.total)
    console.warn('Account email budget warning', { used, limit: limits.total });
  return used > 0;
}
