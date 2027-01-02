import type { Express, RequestHandler } from 'express';
import type { PrismaClient } from '@prisma/client';
import { requireAuth, requireAdmin } from '../middleware/auth.ts';
import { authenticatedUser, canSetCoverPhoto } from './auth-helpers.ts';
import { catalogPhotos, galleryFor, publishedPlant } from './catalog.ts';
import { photoUsage } from './photoLimits.ts';
import { addPlantPhoto, approvePhoto, removePlantPhoto } from './plantPhotos.ts';

function validId(id: number) {
  return Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
}

const contributionSelect = {
  id: true,
  imageUrl: true,
  thumbnailUrl: true,
  pending: true,
  caption: true,
  plant: { select: { name: true } },
} as const;
export function registerPhotoRoutes(
  app: Express,
  prisma: PrismaClient,
  uploads: { personal: RequestHandler[]; archive: RequestHandler[] },
) {
  app.get('/api/users/me/photos', requireAuth, async (req, res) => {
    const userId = authenticatedUser(req).id;
    const where = { source: 'USER', userId } as const;
    // A withdrawn listing still consumes space. Allow its contributor to
    // delete their own photo without disclosing the listing or its media.
    const [usage, photos, unavailable] = await Promise.all([
      photoUsage(prisma, where),
      prisma.plantPhoto.findMany({
        where: { ...where, plant: publishedPlant },
        select: contributionSelect,
        orderBy: { id: 'desc' },
      }),
      prisma.plantPhoto.findMany({
        where: { ...where, plant: { NOT: publishedPlant } },
        select: { id: true, uploadedAt: true },
        orderBy: { id: 'desc' },
      }),
    ]);
    res.json({ usage, photos, unavailable });
  });
  app.get('/api/admin/photos/pending', ...requireAdmin, async (req, res) => {
    const photos = await prisma.plantPhoto.findMany({
      where: { source: 'USER', pending: true, plant: publishedPlant },
      select: contributionSelect,
      orderBy: { id: 'asc' },
      take: 50,
    });
    const usage = await photoUsage(prisma, { source: 'ARCHIVE', userId: authenticatedUser(req).id });
    res.json({ photos, usage });
  });
  app.post('/api/admin/photos/:id/approve', ...requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!validId(id) || !(await approvePhoto(prisma, id)))
      return res.status(404).json({ error: 'Submission unavailable.' });
    res.json({ id });
  });

  // GET photos for a plant
  app.get('/api/plants/:plantId/photos', requireAuth, async (req, res) => {
    const fullCatalog = req.fullCatalog === true;
    try {
      const photos = catalogPhotos(fullCatalog);
      const rows = await prisma.plantPhoto.findMany({
        ...photos,
        where: { ...photos.where, plantId: parseInt(String(req.params.plantId)), plant: publishedPlant },
      });
      res.json(galleryFor(authenticatedUser(req), rows));
    } catch {
      res.status(500).json({ error: 'Request failed' });
    }
  });

  // An arbitrary URL cannot establish community provenance for a catalog asset.
  app.post('/api/plants/:plantId/photos', requireAuth, (req, res) => {
    res.status(410).json({ error: 'Use the photo upload endpoint' });
  });

  app.post('/api/plants/:plantId/photos/upload', ...uploads.personal, async (req, res) => {
    const plantId = Number(req.params.plantId);
    if (!validId(plantId)) return res.status(400).json({ error: 'Invalid plant ID' });
    if (!req.file) return res.status(400).json({ error: 'No image file provided' });
    const { affirmedOwnWork, caption } = req.body;
    if (affirmedOwnWork !== true && affirmedOwnWork !== 'true')
      return res.status(400).json({ error: 'You must affirm this is your own photo to upload.' });
    const actor = authenticatedUser(req);
    const photo = await addPlantPhoto(prisma, req.file.buffer, {
      plantId,
      userId: actor.id,
      source: 'USER',
      caption: caption || null,
    });
    if (!photo) return res.status(404).json({ error: 'Plant not found' });
    res.json({ ...galleryFor(actor, [photo])[0], pending: true });
  });

  app.post('/api/admin/photos/archive', ...uploads.archive, async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No image file provided' });
    const { plantId, photographerName, attributionNote, caption } = req.body;
    if (typeof plantId !== 'string' || !validId(Number(plantId)))
      return res.status(400).json({ error: 'plantId is required' });
    if (typeof photographerName !== 'string' || !photographerName.trim())
      return res.status(400).json({ error: 'photographerName is required for archive uploads' });
    if (typeof attributionNote !== 'string' || !attributionNote.trim())
      return res.status(400).json({ error: 'attributionNote is required for archive uploads' });
    const actor = authenticatedUser(req);
    const photo = await addPlantPhoto(prisma, req.file.buffer, {
      plantId: Number(plantId),
      userId: actor.id,
      source: 'ARCHIVE',
      caption: caption || null,
      photographerName: photographerName.trim(),
      attributionNote: attributionNote.trim(),
    });
    if (!photo) return res.status(404).json({ error: 'Plant not found' });
    // Curation alone does not grant access to official media.
    res.json(req.fullCatalog ? galleryFor(actor, [photo])[0] : { id: photo.id });
  });

  /**
   * Set the primary (cover) photo for a plant.
   * Body: { photoId }
   */
  app.patch('/api/plants/:id/primary-photo', requireAuth, async (req, res) => {
    try {
      const plantId = parseInt(String(req.params.id));
      const { photoId }: { photoId?: string | number } = req.body;
      if (!validId(Number(photoId))) return res.status(400).json({ error: 'photoId is required' });

      const plant = await prisma.plant.findUnique({ where: { id: plantId } });
      if (!plant) return res.status(404).json({ error: 'Plant not found' });

      if (!canSetCoverPhoto(authenticatedUser(req), plant)) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      // Confirm the photo belongs to this plant
      const photo = await prisma.plantPhoto.findUnique({
        where: { id: Number(photoId), pending: false },
        select: { id: true, plantId: true },
      });
      if (!photo || photo.plantId !== plantId) {
        return res.status(400).json({ error: 'Photo does not belong to this plant' });
      }

      const updated = await prisma.plant.update({
        where: { id: plantId },
        data: { primaryPhotoId: Number(photoId) },
        select: { id: true },
      });
      res.json(updated);
    } catch {
      res.status(500).json({ error: 'Request failed' });
    }
  });

  // DELETE photo
  app.delete('/api/photos/:id', requireAuth, async (req, res) => {
    try {
      const photoId = Number(req.params.id);
      if (!validId(photoId)) return res.status(400).json({ error: 'Invalid photo ID' });
      const result = await removePlantPhoto(prisma, authenticatedUser(req), photoId);
      if (result === 'missing') return res.status(404).json({ error: 'Photo not found' });
      if (result === 'forbidden') return res.status(403).json({ error: 'Forbidden' });
      res.json({ message: 'Photo deleted' });
    } catch {
      res.status(500).json({ error: 'Request failed' });
    }
  });
}
