import type { PrismaClient } from '@prisma/client';
import type { Express, RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import { catalogReadSelect, catalogPhotos, publishedPlant } from './catalog.ts';
import { catalogResult, nameReviewSelect, withNames } from './catalogNames.ts';
import { namesFor, searchKey } from '../../shared/cultivarNames.ts';
import { authenticatedUser, catalogAccess } from './auth-helpers.ts';

const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
const orderBy = { id: 'asc' } as const;
const snapshot = <T>(items: T[]) => ({ schemaVersion: 1, items });

async function catalog(db: PrismaClient, full: boolean) {
  const select = {
    ...catalogReadSelect(full),
    publicId: true,
    engTrans: true,
    nameReviews: nameReviewSelect,
  };
  if (full)
    Object.assign(select, {
      collectionCount: true,
      extinctionStatus: true,
      // Keep files and credit in the photo inventory, independent of record changes.
      primaryPhoto: { where: catalogPhotos(true).where, select: { publicId: true } },
      plantTags: {
        orderBy,
        select: {
          id: true,
          source: true,
          tag: {
            select: {
              id: true,
              name: true,
              displayName: true,
              category: true,
              color: true,
              sortOrder: true,
            },
          },
        },
      },
    });
  const rows = await db.plant.findMany({
    where: publishedPlant,
    select,
    orderBy: full ? [{ collectionCount: 'desc' }, { name: 'asc' }, orderBy] : orderBy,
  });
  const recent = full
    ? await db.plant.findMany({
        where: publishedPlant,
        select: { id: true },
        orderBy: [{ lastCollected: 'desc' }, { name: 'asc' }, orderBy],
      })
    : [];
  const rank = new Map(recent.map(({ id }, index) => [id, index]));
  return snapshot(
    rows.map((row, popularityRank) => {
      const { listing, additional } = namesFor(withNames(row));
      const keys = [listing, ...additional.flatMap((f) => [f.text, f.variant, ...(f.searchAliases ?? [])])];
      return {
        ...catalogResult(row, full),
        publicId: row.publicId,
        recentRank: rank.get(row.id),
        popularityRank: full ? popularityRank : undefined,
        searchKeys: [...new Set(keys.filter((key): key is string => Boolean(key)).map(searchKey))],
      };
    }),
  );
}

async function photos(db: PrismaClient) {
  const rows = await db.plant.findMany({
    where: { ...publishedPlant, primaryPhotoId: { not: null } },
    orderBy,
    select: {
      publicId: true,
      primaryPhoto: {
        where: catalogPhotos(true).where,
        select: { publicId: true, imageUrl: true, thumbnailUrl: true, photographerName: true, source: true },
      },
    },
  });
  return snapshot(
    rows.flatMap(({ publicId, primaryPhoto }) => {
      if (!primaryPhoto) return [];
      const { imageUrl, thumbnailUrl, ...credit } = primaryPhoto;
      // Some legacy rows put the original in both columns. Leave those for backfill.
      const thumb = thumbnailUrl && thumbnailUrl !== imageUrl ? thumbnailUrl : null;
      return [{ ...credit, cultivar: publicId, thumbnailUrl: thumb, version: digest(thumb || 'missing') }];
    }),
  );
}

async function personal(db: PrismaClient, userId: string, wishlist: boolean) {
  const lists = await db.list.findMany({
    where: { userId, name: wishlist ? 'Wishlist' : { not: 'Wishlist' } },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, orderBy],
    select: {
      id: true,
      publicId: true,
      name: true,
      description: true,
      color: true,
      isDefault: true,
      isPublic: true,
      createdAt: true,
      updatedAt: true,
      listPlants: {
        where: { userPlant: { userId } },
        orderBy,
        select: {
          id: true,
          publicId: true,
          dateAdded: true,
          createdAt: true,
          userPlant: { select: { publicId: true } },
        },
      },
    },
  });
  if (wishlist) return snapshot(lists);
  const plants = await db.userPlant.findMany({
    where: { userId },
    orderBy,
    select: {
      id: true,
      publicId: true,
      customName: true,
      customHybridizer: true,
      customBlossom: true,
      customFoliage: true,
      customHabit: true,
      customNotes: true,
      dateAcquired: true,
      sourceNotes: true,
      createdAt: true,
      updatedAt: true,
      catalogPlant: { where: publishedPlant, select: { publicId: true } },
    },
  });
  return { ...snapshot(lists), plants };
}

export function registerSync(app: Express, db: PrismaClient, requireAuth: RequestHandler) {
  const cache = new Map<string, ReturnType<typeof encode> & { revision: string }>();
  app.get('/api/v1/sync/:dataset', requireAuth, async (req, res) => {
    const { dataset } = req.params;
    const owner = authenticatedUser(req).id;
    const full = req.fullCatalog === true;
    if (dataset === 'access') {
      return res.json({ account: owner, ...(await catalogAccess(db, owner)) });
    }
    if (dataset === 'photos' && !full) return res.status(403).json({ error: 'Catalog access required' });
    const shared = dataset === 'catalog' || dataset === 'photos';
    const scope = shared ? dataset + '/' + full : dataset + '/' + owner;
    let entry;
    if (shared) {
      const { revision } = await db.syncRevision.findUniqueOrThrow({ where: { id: 1 } });
      entry = cache.get(scope);
      if (entry?.revision !== revision) {
        const data = dataset === 'photos' ? await photos(db) : await catalog(db, full);
        entry = encode(scope, data);
        cache.set(scope, { ...entry, revision });
      }
    } else if (dataset === 'collections' || dataset === 'wishlist') {
      entry = encode(scope, await personal(db, owner, dataset === 'wishlist'));
    } else return res.sendStatus(404);
    res.set('ETag', entry.etag);
    if (req.get('If-None-Match') === entry.etag) return res.status(304).end();
    res.type('json').send(entry.body);
  });
}

function encode(scope: string, data: unknown) {
  const body = JSON.stringify(data);
  return { body, etag: 'W/"' + digest(scope + ':' + body) + '"' };
}
