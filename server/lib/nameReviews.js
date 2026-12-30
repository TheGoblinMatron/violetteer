import { publishedPlant } from './catalog.js';
import { namesFor } from '../../shared/cultivarNames.js';
import { proposalSource, withNames } from './catalogNames.js';

const reviewFields = {
  id: true, recNum: true, name: true, regNum: true, hybridizer: true,
  alias: true, engTrans: true,
  nameReviews: {
    orderBy: { revision: 'desc' },
    select: {
      kind: true, revision: true, source: true, value: true, reviewedAt: true,
      reviewer: { select: { name: true, username: true } },
    },
  },
};

export function reviewItems(record) {
  const { nameReviews, ...plant } = record;
  const { listing, additional } = namesFor(withNames(plant));
  const current = namesFor(withNames(record)).additional;
  return additional.flatMap(form => {
    const source = proposalSource(listing, form);
    if (!source) return [];
    const history = nameReviews.filter(row => row.kind === form.kind);
    const latest = history[0];
    return [{
      plantId: plant.id, listing, regNum: plant.regNum, hybridizer: plant.hybridizer,
      kind: form.kind, source, options: [form.text, form.variant].filter(Boolean),
      context: current.find(other => other.kind !== form.kind && other.kind !== 'alias'),
      revision: latest?.revision ?? 0,
      approved: latest?.source === source ? latest.value : null,
      history: history.map(row => ({
        value: row.value, reviewedAt: row.reviewedAt, revision: row.revision,
        reviewer: row.reviewer?.username || row.reviewer?.name || 'Administrator',
      })),
    }];
  });
}

export async function getReviewItems(db) {
  const plants = await db.plant.findMany({
    where: { AND: [publishedPlant, { OR: [{ alias: { not: null } }, { engTrans: { startsWith: 'Possibly:', mode: 'insensitive' } }] }] },
    select: reviewFields,
  });
  return plants.flatMap(reviewItems).sort((a, b) =>
    a.listing.localeCompare(b.listing) || a.plantId - b.plantId || a.kind.localeCompare(b.kind));
}

class ReviewError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const conflict = () => new ReviewError(409, 'The proposal or review has changed. Reload the queue before saving.');

export async function saveReview(db, plantId, kind, input, reviewerId) {
  if (!Number.isSafeInteger(plantId) || plantId < 1 || plantId > 2147483647 ||
      !['english', 'cyrillic'].includes(kind) || typeof input?.value !== 'string' ||
      typeof input.source !== 'string' || !Number.isInteger(input.revision) || !reviewerId) {
    throw new ReviewError(400, 'Invalid review request.');
  }
  const value = input.value.trim().normalize('NFC');
  if (value.length > 150 || !/\p{L}/u.test(value) || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) ||
      /^(?:Possibly:|[?=+@-])/i.test(value)) {
    throw new ReviewError(400, 'Enter a single name of up to 150 characters, without suggestion markers.');
  }
  if (kind === 'cyrillic' && !/\p{Script=Cyrillic}/u.test(value)) {
    throw new ReviewError(400, 'Include Cyrillic letters in this spelling.');
  }
  if (kind === 'english' && !/\p{Script=Latin}/u.test(value)) {
    throw new ReviewError(400, 'Include Latin letters in the English translation.');
  }
  return db.$transaction(async tx => {
    const record = await tx.plant.findUnique({ where: { id: plantId, ...publishedPlant }, select: reviewFields });
    const item = record && reviewItems(record).find(row => row.kind === kind);
    if (!item) throw new ReviewError(404, 'There is no matching name proposal.');
    if (input.source !== item.source || input.revision !== item.revision) throw conflict();
    if (value === item.approved) throw new ReviewError(400, 'This name is already approved.');
    // Append only. The compound primary key prevents simultaneous saves from overwriting each other.
    await tx.growerNameReview.create({
      data: { plantId, kind, source: item.source, value, reviewerId, revision: item.revision + 1 },
    });
    const updated = await tx.plant.findUnique({ where: { id: plantId, ...publishedPlant }, select: reviewFields });
    return { items: reviewItems(updated), names: namesFor(withNames(updated)) };
  }, { isolationLevel: 'Serializable' });
}

function handleError(res, error) {
  if (error.code === 'P2002' || error.code === 'P2034') error = conflict();
  if (error instanceof ReviewError) return res.status(error.status).json({ error: error.message });
  console.error('Name review failed', error.code);
  return res.status(500).json({ error: 'Could not process name reviews. Please try again.' });
}

export function registerNameReviewRoutes(app, db, requireAdmin) {
  const path = '/api/admin/name-reviews';
  app.get(path, requireAdmin, async (_req, res) => {
    try {
      res.set('Cache-Control', 'no-store').json(await getReviewItems(db));
    } catch (error) {
      handleError(res, error);
    }
  });
  app.post(`${path}/:plantId/:kind`, requireAdmin, async (req, res) => {
    try {
      const result = await saveReview(db, Number(req.params.plantId), req.params.kind, req.body, req.user.id);
      res.status(201).json(result);
    } catch (error) {
      handleError(res, error);
    }
  });
}
