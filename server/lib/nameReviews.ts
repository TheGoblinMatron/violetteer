import type { Express, Request, RequestHandler, Response } from 'express';
import type { Prisma, PrismaClient } from '@prisma/client';
import { authenticatedUser } from './auth-helpers.ts';
import { publishedPlant } from './catalog.ts';
import { namesFor } from '../../shared/cultivarNames.ts';
import { proposalSource, withNames } from './catalogNames.ts';

const reviewFields = {
  id: true,
  recNum: true,
  name: true,
  regNum: true,
  hybridizer: true,
  alias: true,
  engTrans: true,
  nameReviews: {
    orderBy: { revision: 'desc' },
    select: {
      kind: true,
      revision: true,
      source: true,
      value: true,
      reviewedAt: true,
      reviewer: { select: { name: true, username: true } },
    },
  },
} satisfies Prisma.PlantSelect;

export type ReviewRecord = Prisma.PlantGetPayload<{ select: typeof reviewFields }>;

export function reviewItems(record: ReviewRecord) {
  const { nameReviews, ...plant } = record;
  const { listing, additional } = namesFor(withNames(plant));
  const current = namesFor(withNames(record)).additional;
  return additional.flatMap((form) => {
    const source = proposalSource(listing, form);
    if (!source || form.kind === 'alias') return [];
    const history = nameReviews.filter((row) => row.kind === form.kind);
    const latest = history[0];
    return [
      {
        plantId: plant.id,
        listing,
        regNum: plant.regNum,
        hybridizer: plant.hybridizer,
        kind: form.kind,
        source,
        options: [form.text, form.variant].filter((text) => text !== undefined),
        context: current.find((other) => other.kind !== form.kind && other.kind !== 'alias'),
        revision: latest?.revision ?? 0,
        approved: latest?.source === source ? latest.value : null,
        history: history.map((row) => ({
          value: row.value,
          reviewedAt: row.reviewedAt,
          revision: row.revision,
          reviewer: row.reviewer?.username || row.reviewer?.name || 'Administrator',
        })),
      },
    ];
  });
}

export async function getReviewItems(db: PrismaClient) {
  const plants = await db.plant.findMany({
    where: {
      AND: [
        publishedPlant,
        { OR: [{ alias: { not: null } }, { engTrans: { startsWith: 'Possibly:', mode: 'insensitive' } }] },
      ],
    },
    select: reviewFields,
  });
  return plants
    .flatMap(reviewItems)
    .sort(
      (a, b) => a.listing.localeCompare(b.listing) || a.plantId - b.plantId || a.kind.localeCompare(b.kind),
    );
}

class ReviewError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const conflict = () =>
  new ReviewError(409, 'The proposal or review has changed. Reload the queue before saving.');

export async function saveReview(
  db: PrismaClient,
  plantId: number,
  kind: string,
  input: { value?: unknown; source?: unknown; revision?: unknown } | null,
  reviewerId: string,
) {
  if (
    !Number.isSafeInteger(plantId) ||
    plantId < 1 ||
    plantId > 2147483647 ||
    (kind !== 'english' && kind !== 'cyrillic') ||
    typeof input?.value !== 'string' ||
    typeof input.source !== 'string' ||
    !Number.isInteger(input.revision) ||
    !reviewerId
  ) {
    throw new ReviewError(400, 'Invalid review request.');
  }
  const value = input.value.trim().normalize('NFC');
  if (
    value.length > 150 ||
    !/\p{L}/u.test(value) ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) ||
    /^(?:Possibly:|[?=+@-])/i.test(value)
  ) {
    throw new ReviewError(400, 'Enter a single name of up to 150 characters, without suggestion markers.');
  }
  if (kind === 'cyrillic' && !/\p{Script=Cyrillic}/u.test(value)) {
    throw new ReviewError(400, 'Include Cyrillic letters in this spelling.');
  }
  if (kind === 'english' && !/\p{Script=Latin}/u.test(value)) {
    throw new ReviewError(400, 'Include Latin letters in the English translation.');
  }
  return db.$transaction(
    async (tx) => {
      const record = await tx.plant.findUnique({
        where: { id: plantId, ...publishedPlant },
        select: reviewFields,
      });
      const item = record && reviewItems(record).find((row) => row.kind === kind);
      if (!item) throw new ReviewError(404, 'There is no matching name proposal.');
      if (input.source !== item.source || input.revision !== item.revision) throw conflict();
      if (value === item.approved) throw new ReviewError(400, 'This name is already approved.');
      // Append only. The compound primary key prevents simultaneous saves from overwriting each other.
      await tx.growerNameReview.create({
        data: { plantId, kind, source: item.source, value, reviewerId, revision: item.revision + 1 },
      });
      const updated = await tx.plant.findUnique({
        where: { id: plantId, ...publishedPlant },
        select: reviewFields,
      });
      if (!updated) throw conflict();
      return { items: reviewItems(updated), names: namesFor(withNames(updated)) };
    },
    { isolationLevel: 'Serializable' },
  );
}

function handleError(res: Response, error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (code === 'P2002' || code === 'P2034') error = conflict();
  if (error instanceof ReviewError) return res.status(error.status).json({ error: error.message });
  console.error('Name review failed', code);
  return res.status(500).json({ error: 'Could not process name reviews. Please try again.' });
}

export function registerNameReviewRoutes(
  app: Express,
  db: PrismaClient,
  requireAdmin: RequestHandler | RequestHandler[],
) {
  const path = '/api/admin/name-reviews';
  app.get(path, requireAdmin, async (_req: Request, res: Response) => {
    try {
      res.set('Cache-Control', 'no-store').json(await getReviewItems(db));
    } catch (error) {
      handleError(res, error);
    }
  });
  app.post(
    `${path}/:plantId/:kind`,
    requireAdmin,
    async (req: Request<{ plantId: string; kind: string }>, res: Response) => {
      try {
        const result = await saveReview(
          db,
          Number(req.params.plantId),
          req.params.kind,
          req.body,
          authenticatedUser(req).id,
        );
        res.status(201).json(result);
      } catch (error) {
        handleError(res, error);
      }
    },
  );
}
