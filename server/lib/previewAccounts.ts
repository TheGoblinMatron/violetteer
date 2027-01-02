import type { PrismaClient, Prisma } from '@prisma/client';
import type { Express, RequestHandler } from 'express';
import { authenticatedUser, canResetPreviewAccounts } from './auth-helpers.ts';

// Only the untouched user and single password credential created during sign-up.
const emptySignup = {
  suspendedAt: null,
  emailVerified: false,
  isAdmin: false,
  isAvsaMember: false,
  username: null,
  image: null,
  displayName: null,
  bio: null,
  location: null,
  website: null,
  socialInstagram: null,
  socialFacebook: null,
  socialTwitter: null,
  profileIsPublic: true,
  showEmail: false,
  localClub: null,
  otherAffiliation: null,
  sessions: { none: {} },
  catalogGrants: { none: {} },
  lists: { every: { name: 'Wishlist', listPlants: { none: {} } } },
  userPlants: { none: {} },
  photos: { none: {} },
  reviews: { none: {} },
  nameReviews: { none: {} },
} satisfies Prisma.UserWhereInput;

export function registerPreviewAccounts(
  app: Express,
  prisma: PrismaClient,
  requireAdmin: RequestHandler[],
  invalidateStats: () => void,
) {
  const path = '/api/admin/preview-accounts';
  const handler =
    (reset: boolean): RequestHandler =>
    async (req, res) => {
      const actor = authenticatedUser(req);
      if (!canResetPreviewAccounts(actor)) return res.sendStatus(404);
      if (
        !process.env.FRONTEND_URL ||
        req.get('origin') !== process.env.FRONTEND_URL ||
        !req.is('application/json')
      )
        return res.sendStatus(403);
      const { email, userId } = req.body ?? {};
      if (
        typeof email !== 'string' ||
        !canResetPreviewAccounts(actor, email) ||
        (reset && (typeof userId !== 'string' || !userId))
      )
        return res.sendStatus(422);

      try {
        const id = await prisma.$transaction(async (tx) => {
          // Check the connected database, then lock before reading relations. Foreign
          // key inserts and concurrent verification must serialize with deletion.
          const [target] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "User" WHERE current_database() = 'violetteer_preview'
          AND email = ${email} FOR UPDATE`;
          if (!target || target.id === actor.id || (reset && target.id !== userId)) return;
          // Prevent a concurrent edit to the automatic list during the reset check.
          const [untouched] = await tx.$queryRaw<{ id: number }[]>`
            SELECT id FROM "List" WHERE "userId" = ${target.id} AND name = 'Wishlist'
            AND "createdAt" = "updatedAt" AND NOT "isPublic" AND NOT "isDefault"
            AND description = 'Varieties I''d love to add to my collection' AND color = '#E91E63'
            FOR UPDATE`;
          if (!untouched) return;
          const signup = await tx.user.findFirst({
            where: { id: target.id, email, ...emptySignup },
            select: { accounts: { select: { accountId: true, providerId: true } } },
          });
          if (
            signup?.accounts.length !== 1 ||
            signup.accounts[0].providerId !== 'credential' ||
            signup.accounts[0].accountId !== target.id
          )
            return;
          if (reset) {
            await tx.verification.deleteMany({
              where: { identifier: { startsWith: 'reset-password:' }, value: target.id },
            });
            await tx.user.delete({ where: { id: target.id }, select: { id: true } });
          }
          return target.id;
        });
        if (!id) return res.sendStatus(422);
        if (!reset) return res.json({ userId: id });
        invalidateStats();
        console.info('Preview signup reset', {
          actorId: actor.id,
          targetId: id,
          at: new Date().toISOString(),
        });
        return res.sendStatus(204);
      } catch {
        return res.sendStatus(500);
      }
    };
  app.post(path + '/inspect', ...requireAdmin, handler(false));
  app.post(path + '/reset', ...requireAdmin, handler(true));
}
