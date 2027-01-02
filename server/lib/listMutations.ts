import { createPersonalRecord, RecordLimitError } from './recordLimits.ts';
import type { Express, RequestHandler, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { authenticatedUser } from './auth-helpers.ts';

function listId(value: unknown) {
  const id = Number(value);
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) && id <= 2147483647 ? id : null;
}

// Only accept scalar fields. Never forward Prisma update operators from JSON.
function fields(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const { name, description, color, isPublic } = body as Record<string, unknown>;
  if (
    (name !== undefined && (typeof name !== 'string' || !name.trim())) ||
    (description != null && typeof description !== 'string') ||
    (color != null && typeof color !== 'string') ||
    (isPublic !== undefined && typeof isPublic !== 'boolean')
  )
    return;
  return { name: name?.trim(), description, color, isPublic };
}

function failure(res: Response, error: unknown) {
  if (error && typeof error === 'object' && 'code' in error) {
    if (error.code === 'P2034') return res.status(409).json({ error: 'List changed. Please retry.' });
    if (error.code === 'P2002') return res.status(409).json({ error: 'List name already in use' });
    if (error.code === 'P2025') return res.status(404).json({ error: 'List not found' });
  }
  return res.status(500).json({ error: 'Request failed' });
}

export function registerListMutations(app: Express, prisma: PrismaClient, requireAuth: RequestHandler) {
  app.post('/api/lists', requireAuth, async (req, res) => {
    const data = fields(req.body);
    if (!data?.name) return res.status(400).json({ error: 'Invalid list fields' });
    try {
      const userId = authenticatedUser(req).id;
      const name = data.name;
      const list = await createPersonalRecord(prisma, userId, async (tx, check) => {
        await check('collections');
        return tx.list.create({
          data: { ...data, name, userId },
          include: { listPlants: true },
        });
      });
      res.json(list);
    } catch (error) {
      if (error instanceof RecordLimitError) throw error;
      failure(res, error);
    }
  });

  app.put('/api/lists/:id', requireAuth, async (req, res) => {
    const id = listId(req.params.id);
    const userId = authenticatedUser(req).id;
    if (!id) return res.status(404).json({ error: 'List not found' });
    try {
      const where = { id, userId };
      const list = await prisma.list.findUniqueOrThrow({ where, select: { name: true } });
      const data = fields(req.body);
      if (!data) return res.status(400).json({ error: 'Invalid list fields' });
      if (list.name === 'Wishlist' && data.name !== undefined && data.name !== list.name)
        return res.status(400).json({ error: 'Cannot rename Wishlist' });
      res.json(await prisma.list.update({ where, data }));
    } catch (error) {
      failure(res, error);
    }
  });

  app.delete('/api/lists/:id', requireAuth, async (req, res) => {
    const id = listId(req.params.id);
    const userId = authenticatedUser(req).id;
    if (!id) return res.status(404).json({ error: 'List not found' });
    try {
      const deleted = await prisma.$transaction(
        async (tx) => {
          const where = { id, userId };
          const list = await tx.list.findUniqueOrThrow({ where, select: { name: true } });
          if (list.name === 'Wishlist') return false;
          if (list.name === 'My Collection') {
            // Popularity counts collectors, even when several specimens share a cultivar.
            await tx.plant.updateMany({
              where: {
                collectionCount: { gt: 0 },
                userPlants: { some: { userId, listEntries: { some: { listId: id } } } },
              },
              data: { collectionCount: { decrement: 1 } },
            });
          }
          // ON DELETE CASCADE removes ListPlant rows only. UserPlant owns the notes.
          await tx.list.delete({ where });
          return true;
        },
        { isolationLevel: 'Serializable' },
      );
      if (!deleted) return res.status(400).json({ error: 'Cannot delete Wishlist' });
      res.json({ message: 'List deleted' });
    } catch (error) {
      failure(res, error);
    }
  });
}
