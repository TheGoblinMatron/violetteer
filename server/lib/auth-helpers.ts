import type { Plant, PlantPhoto, Prisma, User } from '@prisma/client';

// Express does not narrow the request type across middleware. Keep the user
// optional on public routes and require a concrete identity for owner filters.
export function authenticatedUser<T extends { id: string }>(req: { user?: T }) {
  if (!req.user) throw new Error('Authentication required');
  return req.user;
}

type Actor = Pick<User, 'isAdmin'> | null;
interface GrantLookup {
  catalogGrant: {
    findFirst(args: Prisma.CatalogGrantFindFirstArgs): PromiseLike<{ expiresAt: Date } | null> | null;
  };
}

/**
 * Authorization helpers.
 *
 * Every authorization check in the API should go through one of these
 * functions. No route handler (or middleware) should read `user.isAdmin`
 * directly.
 *
 * Personal catalog access is independent of administrative permissions.
 */

// Resolve against the current account on every request, including session
// refreshes. The end of the grant is exclusive. Grants can overlap.
export async function catalogAccess(
  prisma: GrantLookup,
  userId: string | null | undefined,
  now = new Date(),
) {
  if (!userId) return { full: false, expiresAt: null };
  const grant = await prisma.catalogGrant.findFirst({
    where: { userId, startsAt: { lte: now }, expiresAt: { gt: now }, revokedAt: null },
    orderBy: { expiresAt: 'desc' },
    select: { expiresAt: true },
  });
  return { full: Boolean(grant), expiresAt: grant?.expiresAt ?? null };
}

/**
 * @param {{ isAdmin: boolean } | null | undefined} user
 * @returns {boolean}
 */
export function canCurateArchive(user: Actor | undefined) {
  return Boolean(user?.isAdmin);
}

function disposableEmails() {
  if (
    process.env.VIOLETTEER_ENV !== 'preview' ||
    !process.env.DATABASE_URL ||
    new URL(process.env.DATABASE_URL).pathname !== '/violetteer_preview'
  )
    return [];
  const addresses = (process.env.PREVIEW_RESET_EMAILS ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase());
  return addresses.every((value) => /^[^@\s*]+@[^@\s*]+$/.test(value)) ? addresses : [];
}

export function canResetPreviewAccounts(actor: Pick<User, 'isAdmin' | 'emailVerified'>, email?: string) {
  if (!actor.isAdmin || !actor.emailVerified || !process.env.FRONTEND_URL) return false;
  const addresses = disposableEmails();
  return email === undefined ? addresses.length > 0 : addresses.includes(email);
}

/**
 * Catalog-plant edits include: editing fields, approving contributions,
 * managing tags. Today: admin only.
 *
 * Future: hybridizers can edit catalog plants where plant.hybridizer
 * matches user.verifiedHybridizerName.
 *
 * @param {{ isAdmin: boolean, verifiedHybridizerName?: string } | null} user
 * @param {{ hybridizer?: string | null }} plant
 */
export function canEditCatalogPlant(user: Actor, _plant?: Pick<Plant, 'hybridizer'>) {
  if (!user) return false;
  if (user.isAdmin) return true;
  // Future: hybridizer self-curation goes here.
  // if (user.verifiedHybridizerName && plant.hybridizer === user.verifiedHybridizerName) return true;
  return false;
}

/**
 * Setting the primary (cover) photo on a plant.
 * Today: admin only. Same future arc as canEditCatalogPlant.
 */
export function canSetCoverPhoto(user: Actor, plant: Pick<Plant, 'hybridizer'>) {
  return canEditCatalogPlant(user, plant);
}

/**
 * Deleting a photo. Rules:
 * - USER-source photos: only the uploader or an admin.
 * - ARCHIVE / AVSA_SEEDED photos: admin only.
 *
 * @param {{ id: string, isAdmin: boolean } | null} user
 * @param {{ userId: string | null, source: string }} photo
 */
export function canDeletePhoto(
  user: Pick<User, 'id' | 'isAdmin'> | null,
  photo: Pick<PlantPhoto, 'source' | 'userId'>,
) {
  if (!user) return false;
  if (user.isAdmin) return true;
  if (photo.source === 'USER' && photo.userId === user.id) return true;
  return false;
}

export function canManageAccess(actor: Pick<User, 'isAdmin' | 'emailVerified'>) {
  return actor.isAdmin && actor.emailVerified;
}
