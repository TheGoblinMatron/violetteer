import { registerSync } from './lib/sync.ts';
import type { Prisma, Review } from '@prisma/client';
import type { AdminStats, ListFields, ProfileFields, UserPlantFields } from '../shared/api.ts';
import { registerNameReviewRoutes } from './lib/nameReviews.ts';
import { redeemFirstClass } from './lib/legacyGrants.ts';
import {
  changesListing,
  findCatalogPage,
  withNames,
  catalogResult,
  listWithNames,
  userPlantWithNames,
} from './lib/catalogNames.ts';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import express from 'express';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { prisma } from './lib/prisma.ts';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './lib/auth.ts';
import { requireAuth, optionalAuth, requireAdmin, requireCatalogEditor } from './middleware/auth.ts';
import { authenticatedUser, canDeletePhoto, canSetCoverPhoto } from './lib/auth-helpers.ts';
import {
  catalogPhotos,
  catalogReadSelect,
  editableFields,
  galleryFor,
  listInclude,
  publishedPlant,
  reviewSelect,
  userPlantInclude,
} from './lib/catalog.ts';
import { generateDescription } from './lib/plantDescription.ts';
import { accessGate } from './lib/runtime.ts';
import {
  deleteAvatar,
  deletePhotoFiles,
  localAvatarPath,
  localPhotoPath,
  InvalidImageError,
  useLocalMedia,
  uploadAvatar,
  uploadImageVersions,
  storageConfigured,
  usesR2,
  validMediaKey,
} from './lib/spaces.ts';
import { randomUUID } from 'crypto';
import multer from 'multer';

type ReviewInput = Pick<Review, 'content'> & Partial<Pick<Review, 'userName' | 'rating' | 'title'>>;
type UserPlantInput = Partial<UserPlantFields> & { catalogPlantId?: string | number | null };

export const app = express();
const hosted = process.env.NODE_ENV === 'production';

app.get('/healthz', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
});

app.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
if (hosted) {
  app.use(accessGate(process.env.CF_ACCESS_ISSUER!, process.env.CF_ACCESS_AUD!));
}

// Key hosted limits by a signed tester identity, never a caller-supplied IP.
function requestLimit(max: number, windowMs: number) {
  return rateLimit({
    max,
    windowMs,
    standardHeaders: true,
    legacyHeaders: false,
    ...(hosted && { keyGenerator: (req) => req.tester! }),
    message: { error: 'Too many requests, please try again later.' },
  });
}

if (hosted) app.use(requestLimit(600, 60_000));
const uploadLimit = requestLimit(30, 60_000);
function allowUpload(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (process.env.DISABLE_UPLOADS === 'true') {
    return res.status(503).json({ error: 'Uploads temporarily disabled' });
  }
  return hosted ? uploadLimit(req, res, next) : next();
}

// Configure multer for handling file uploads (memory storage)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB max
  },
  fileFilter: (req, file, cb) => {
    // Only allow images
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
});

app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  }),
);
const authLimiter = requestLimit(100, 15 * 60_000);
app.use('/api/auth', authLimiter, toNodeHandler(auth));

app.use(express.json());
registerNameReviewRoutes(app, prisma, requireAdmin);
registerSync(app, prisma, requireAuth);

if (useLocalMedia) {
  app.get('/api/local-avatars/:userId/:version.webp', requireAuth, async (req, res) => {
    if (typeof req.params.userId !== 'string') return res.sendStatus(404);
    const owner = await prisma.user.findFirst({
      where: {
        id: req.params.userId,
        image: req.path,
        OR: [{ profileIsPublic: true }, { id: authenticatedUser(req).id }],
      },
      select: { id: true },
    });
    if (!owner) return res.sendStatus(404);
    res.sendFile(localAvatarPath(owner.id), { dotfiles: 'allow', cacheControl: false });
  });
}

const claimLimit = rateLimit({
  windowMs: 15 * 60_000,
  max: 10,
  keyGenerator: (req) => authenticatedUser(req).id,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});
app.post('/api/v1/me/first-class', requireAuth, claimLimit, async (req, res) => {
  const user = authenticatedUser(req);
  if (!user.emailVerified) return res.status(403).json({ error: 'Verify your email first.' });
  const result = await redeemFirstClass(prisma, user.id, req.body, process.env.FIRST_CLASS_POWER_FILE);
  res.status(result.status).json(result.body);
});

if (usesR2 || useLocalMedia) {
  // The Worker reads the private object only after the same grant and
  // publication checks used by the catalog. Never hand out a bucket URL.
  app.get('/api/media/*path', requireAuth, async (req, res) => {
    if (!Array.isArray(req.params.path)) return res.sendStatus(404);
    const key = req.params.path.join('/');
    if (!validMediaKey(key)) return res.sendStatus(404);
    const url = '/api/media/' + key;
    const allowed = key.startsWith('avatars/')
      ? await prisma.user.findFirst({
          where: { image: url, OR: [{ profileIsPublic: true }, { id: authenticatedUser(req).id }] },
          select: { id: true },
        })
      : await prisma.plantPhoto.findFirst({
          where: {
            AND: [
              catalogPhotos(req.fullCatalog === true).where,
              { OR: [{ imageUrl: url }, { thumbnailUrl: url }] },
            ],
            plant: publishedPlant,
          },
          select: { id: true },
        });
    if (!allowed) return res.sendStatus(404);
    if (useLocalMedia) {
      return res.sendFile(localPhotoPath(key), { dotfiles: 'allow', cacheControl: false });
    }
    res.set('X-Violetteer-Media', key).status(204).end();
  });
}

// ===== USER PROFILES =====

/**
 * GET current user's profile
 *
 * Returns the full profile for the authenticated user.
 * Used by the Settings page to populate form fields.
 */
app.get('/api/users/me', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: authenticatedUser(req).id },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        displayName: true,
        bio: true,
        location: true,
        website: true,
        username: true,
        socialInstagram: true,
        socialFacebook: true,
        socialTwitter: true,
        profileIsPublic: true,
        showEmail: true,
        isAvsaMember: true,
        localClub: true,
        otherAffiliation: true,
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

/**
 * UPDATE current user's profile
 *
 * Allows updating profile fields but NOT sensitive fields like email or isAdmin.
 */
app.put('/api/users/me', requireAuth, async (req, res) => {
  const userId = authenticatedUser(req).id;
  try {
    // Only allow updating these specific fields
    const body: Partial<ProfileFields> = req.body;
    const allowedFields = [
      'displayName',
      'bio',
      'location',
      'website',
      'username',
      'socialInstagram',
      'socialFacebook',
      'socialTwitter',
      'profileIsPublic',
      'showEmail',
      'isAvsaMember',
      'localClub',
      'otherAffiliation',
    ] as const satisfies readonly (keyof ProfileFields)[];

    const updateData: Partial<ProfileFields> = Object.fromEntries(
      allowedFields.filter((field) => body[field] !== undefined).map((field) => [field, body[field]]),
    );

    // Validate username format and uniqueness if being changed
    if (updateData.username !== undefined) {
      if (updateData.username) {
        // Validate format: lowercase alphanumeric and underscores only
        const usernameRegex = /^[a-z0-9_]+$/;
        if (!usernameRegex.test(updateData.username)) {
          return res.status(400).json({
            error: 'Username can only contain lowercase letters, numbers, and underscores',
          });
        }
        if (updateData.username.length < 3 || updateData.username.length > 30) {
          return res.status(400).json({
            error: 'Username must be between 3 and 30 characters',
          });
        }

        // Check uniqueness
        const existing = await prisma.user.findUnique({
          where: { username: updateData.username },
        });
        if (existing && existing.id !== userId) {
          return res.status(400).json({ error: 'Username already taken' });
        }
      }
    }

    // Validate website URL if provided
    if (updateData.website) {
      try {
        new URL(updateData.website);
      } catch {
        return res.status(400).json({ error: 'Invalid website URL' });
      }
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        displayName: true,
        bio: true,
        location: true,
        website: true,
        username: true,
        socialInstagram: true,
        socialFacebook: true,
        socialTwitter: true,
        profileIsPublic: true,
        showEmail: true,
        createdAt: true,
      },
    });

    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

/**
 * CHECK username availability
 *
 * Public endpoint for real-time validation in the settings form.
 */
app.get('/api/users/check-username/:username', async (req, res) => {
  try {
    const { username } = req.params;

    // Validate format
    const usernameRegex = /^[a-z0-9_]+$/;
    if (!usernameRegex.test(username)) {
      return res.json({ available: false, reason: 'Invalid format' });
    }

    const existing = await prisma.user.findUnique({
      where: { username },
    });

    res.json({ available: !existing });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

/**
 * UPLOAD avatar image
 *
 * Accepts multipart form data with an image file.
 * Stores a 200×200 WebP and updates user.image.
 */
app.post('/api/users/me/avatar', requireAuth, allowUpload, upload.single('avatar'), async (req, res) => {
  const userId = authenticatedUser(req).id;
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }

    if (!storageConfigured && !useLocalMedia) {
      return res.status(500).json({ error: 'Image upload not configured' });
    }

    const imageUrl = await uploadAvatar(req.file.buffer, userId);

    // Update user's image URL in database
    const user = await prisma.user.update({
      where: { id: userId },
      data: { image: imageUrl },
      select: {
        id: true,
        image: true,
      },
    });

    res.json({ image: user.image });
  } catch (error) {
    console.error('Avatar upload error:', error);
    res.status(500).json({ error: 'Failed to upload avatar' });
  }
});

/**
 * DELETE avatar image
 *
 * Removes the user's avatar and sets image to null.
 */
app.delete('/api/users/me/avatar', requireAuth, async (req, res) => {
  const userId = authenticatedUser(req).id;
  try {
    try {
      await deleteAvatar(userId);
    } catch (error) {
      console.error('Avatar storage delete error:', error);
    }

    // Update user to remove image URL
    await prisma.user.update({
      where: { id: userId },
      data: { image: null },
      select: {
        id: true,
        image: true,
      },
    });

    res.json({ image: null });
  } catch (error) {
    console.error('Avatar delete error:', error);
    res.status(500).json({ error: 'Failed to delete avatar' });
  }
});

/**
 * GET public profile by username
 *
 * Returns public profile data. Respects privacy settings.
 * Includes user's public lists.
 */
app.get('/api/users/:username', optionalAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { username: String(req.params.username) },
      include: {
        lists: {
          where: { isPublic: true },
          include: {
            _count: { select: { listPlants: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check privacy - allow if public OR if viewing own profile
    if (!user.profileIsPublic && req.user?.id !== user.id) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    // Calculate stats for the profile
    const [totalPlantsResult, photosContributed, reviewsWritten] = await Promise.all([
      // Count unique plants across all user's lists
      prisma.userPlant.count({
        where: { userId: user.id, listEntries: { some: {} } },
      }),
      // Photos contributed
      prisma.plantPhoto.count({
        where: { userId: user.id },
      }),
      // Reviews written
      prisma.review.count({
        where: { userId: user.id },
      }),
    ]);

    const stats = {
      totalPlants: totalPlantsResult,
      publicLists: user.lists.length,
      photosContributed,
      reviewsWritten,
    };

    // Return public-safe fields only
    res.json({
      id: user.id,
      displayName: user.displayName || user.name,
      username: user.username,
      image: user.image,
      bio: user.bio,
      location: user.location,
      website: user.website,
      socialInstagram: user.socialInstagram,
      socialFacebook: user.socialFacebook,
      socialTwitter: user.socialTwitter,
      email: user.showEmail ? user.email : undefined,
      createdAt: user.createdAt,
      isAvsaMember: user.isAvsaMember,
      localClub: user.localClub,
      otherAffiliation: user.otherAffiliation,
      stats,
      lists: user.lists.map((list) => ({
        id: list.id,
        name: list.name,
        description: list.description,
        color: list.color,
        plantCount: list._count.listPlants,
      })),
      isOwnProfile: req.user?.id === user.id,
    });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

// ===== TAGS =====

/**
 * GET all tags, optionally filtered by category
 *
 * Query parameters:
 *   ?category=color - Filter by category (e.g., 'color', 'bloom_type', 'foliage')
 *
 * Returns tags sorted by sortOrder within each category, with counts of plants using each tag.
 */
app.get('/api/tags', requireAuth, async (req, res) => {
  if (!req.fullCatalog) return res.status(403).json({ error: 'Catalog access required' });
  try {
    const { category } = req.query as { category?: string };

    const tags = await prisma.tag.findMany({
      where: category ? { category } : undefined,
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
      include: {
        _count: {
          select: { plantTags: { where: { plant: publishedPlant } } },
        },
      },
    });

    // Transform to include count as a direct property
    const tagsWithCounts = tags.map((tag) => ({
      id: tag.id,
      category: tag.category,
      name: tag.name,
      displayName: tag.displayName,
      color: tag.color,
      sortOrder: tag.sortOrder,
      plantCount: tag._count.plantTags,
    }));

    res.json(tagsWithCounts);
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// ===== PLANTS =====

/**
 * GET paginated plants from catalog
 *
 * Query parameters:
 *   ?page=1     - Which page to fetch (1-indexed, default: 1)
 *   ?limit=50   - Items per page (default: 50, max: 100)
 *   ?search=    - Optional comma-separated search terms to filter by name
 *                 Multiple terms are AND'd together (must match all)
 *   ?sortBy=    - Sort order: 'name' (default), 'popularity', 'recent'
 *
 * Response format:
 *   {
 *     plants: [...],    // Array of plant objects for this page
 *     total: 5020,      // Total matching plants in database
 *     page: 1,          // Current page number
 *     limit: 50,        // Items per page
 *     totalPages: 101   // Total number of pages
 *   }
 *
 * WHY PAGINATION?
 * Loading 5,000+ plants at once is slow and uses lots of memory.
 * Pagination loads only what's visible (50 items), making the app fast.
 *
 * HOW IT WORKS:
 * - Prisma's `skip` tells the database how many rows to skip
 * - Prisma's `take` tells it how many rows to return
 * - Example: page=3, limit=50 → skip=100, take=50 (rows 101-150)
 */
app.get('/api/plants', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  try {
    // Parse query parameters with defaults
    const page = Math.max(1, parseInt(String(req.query.page)) || 1);
    const limit = Math.max(1, Math.min(parseInt(String(req.query.limit)) || 50, 100)); // Cap at 100
    const searchParam = (req.query.search as string | undefined) || '';
    const sortBy = fullCatalog ? (req.query.sortBy as string | undefined) || 'popularity' : 'name';
    const tagsParam = (req.query.tags as string | undefined) || ''; // Comma-separated tag names (e.g., "pink,blue")
    const hasPhotos = req.query.hasPhotos === 'true'; // Filter to show only plants with images

    if (!fullCatalog && (tagsParam || hasPhotos)) {
      return res.status(403).json({ error: 'Catalog access required for these filters' });
    }

    // Calculate how many rows to skip
    const skip = (page - 1) * limit;

    // Parse search terms (comma-separated)
    const searchTerms = searchParam
      ? searchParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    // Parse tag filters (comma-separated tag names)
    const tagFilters = tagsParam
      ? tagsParam
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : [];

    // Build the WHERE clause
    // Combine all filters into a single AND array for proper logic
    const andConditions: Prisma.PlantWhereInput[] = [];

    // Tag filters
    if (tagFilters.length > 0) {
      tagFilters.forEach((tagName) => {
        andConditions.push({
          plantTags: {
            some: {
              tag: { name: tagName },
            },
          },
        });
      });
    }

    if (hasPhotos) {
      andConditions.push({ primaryPhoto: { is: catalogPhotos(fullCatalog).where } });
    }

    const where = { ...publishedPlant, AND: andConditions };

    // Determine sort order based on sortBy parameter
    // - 'name': Alphabetical A-Z
    // - 'popularity': Most collected first, then alphabetical
    // - 'recent': Most recently added to collections first
    const orderByOptions: Record<string, Prisma.PlantOrderByWithRelationInput[]> = {
      name: [{ name: 'asc' }],
      popularity: [{ collectionCount: 'desc' }, { name: 'asc' }],
      recent: [{ lastCollected: 'desc' }, { name: 'asc' }],
    };
    const orderBy = orderByOptions[sortBy] || orderByOptions.name;

    const { plants, total } = await findCatalogPage(prisma, {
      where,
      searchTerms,
      sortBy,
      orderBy: [...orderBy, { id: 'asc' }],
      skip,
      limit,
      select: catalogReadSelect(fullCatalog),
      full: fullCatalog,
    });

    // Calculate total pages
    const totalPages = Math.ceil(total / limit);

    // Return paginated response with metadata
    res.json({
      plants,
      total,
      page,
      limit,
      totalPages,
    });
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

app.get('/api/plants/all', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  try {
    const plants = await prisma.plant.findMany({
      orderBy: { name: 'asc' },
      where: publishedPlant,
      select: catalogReadSelect(fullCatalog),
    });
    res.json(plants.map((row) => catalogResult(row, fullCatalog)));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

app.get('/api/plants/:id', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  const plantId = Number(req.params.id);
  if (!Number.isInteger(plantId)) return res.status(404).json({ error: 'Plant not found' });

  const plant = await prisma.plant.findUnique({
    where: { id: plantId, ...publishedPlant },
    select: { ...catalogReadSelect(fullCatalog, true), photos: fullCatalog && catalogPhotos(true) },
  });
  if (!plant) return res.status(404).json({ error: 'Plant not found' });

  if (fullCatalog) {
    const wishlistCount = await prisma.listPlant.count({
      where: { userPlant: { catalogPlantId: plantId }, list: { name: 'Wishlist' } },
    });
    const photos = galleryFor(authenticatedUser(req), plant.photos ?? []);
    return res.json(catalogResult({ ...plant, photos, wishlistCount }, true));
  }
  res.json(catalogResult(plant, fullCatalog));
});

app.post('/api/plants', ...requireCatalogEditor, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  try {
    const plantData = editableFields(req.body);
    if (plantData.name === undefined) return res.status(500).json({ error: 'Request failed' });
    const generatedDescription = generateDescription(plantData);
    const plant = await prisma.plant.create({
      data: { ...plantData, name: plantData.name, description: generatedDescription },
      select: catalogReadSelect(fullCatalog),
    });
    res.json(catalogResult(plant, fullCatalog));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// REQUEST contribution to catalog
app.post('/api/plants/:id/contribute', ...requireCatalogEditor, async (req, res) => {
  try {
    const plant = await prisma.plant.update({
      where: { id: parseInt(String(req.params.id)) },
      data: { contributionStatus: 'pending' },
      select: { id: true },
    });
    res.json(plant);
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// UPDATE plant in catalog
app.put('/api/plants/:id', ...requireCatalogEditor, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  try {
    const updateData = editableFields(req.body);

    // Fetch current plant data to merge with updates for description generation
    const currentPlant = await prisma.plant.findUnique({
      where: { id: parseInt(String(req.params.id)), ...publishedPlant },
    });

    if (!currentPlant) {
      return res.status(404).json({ error: 'Plant not found' });
    }

    const listing = withNames(currentPlant).names?.listing ?? currentPlant.name;
    // The identity-only editor sees the projected listing, never the raw conversion.
    if (updateData.name === listing) delete updateData.name;
    if (changesListing(currentPlant, updateData)) {
      return res
        .set('X-Catalog-Conflict', 'review')
        .status(409)
        .json({ error: 'A catalog name correction requires registry review.' });
    }
    if (
      /^Possibly:/i.test(currentPlant.engTrans ?? '') &&
      'engTrans' in updateData &&
      updateData.engTrans !== currentPlant.engTrans
    ) {
      return res
        .set('X-Catalog-Conflict', 'review')
        .status(409)
        .json({ error: 'Use Review grower names to correct this translation.' });
    }
    const mergedData = { ...currentPlant, ...updateData };
    const generatedDescription = generateDescription({ ...mergedData, name: updateData.name ?? listing });

    const plant = await prisma.plant.update({
      where: { id: parseInt(String(req.params.id)), ...publishedPlant },
      data: {
        ...updateData,
        description: generatedDescription,
      },
      select: catalogReadSelect(fullCatalog),
    });
    res.json(catalogResult(plant, fullCatalog));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// DELETE plant from catalog
app.delete('/api/plants/:id', ...requireCatalogEditor, async (req, res) => {
  try {
    await prisma.plant.delete({
      where: { id: parseInt(String(req.params.id)) },
    });
    res.json({ message: 'Plant deleted' });
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// ===== LISTS =====
// Lists are user-specific - each user has their own collection

/**
 * GET all lists FOR THE CURRENT USER
 *
 * IMPORTANT: We filter by userId so users only see their own lists.
 * This is the key to multi-user support!
 */
app.get('/api/lists', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  const userId = authenticatedUser(req).id;
  try {
    const lists = await prisma.list.findMany({
      where: { userId }, // Only this user's lists
      include: listInclude(userId, fullCatalog),
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    res.json(lists.map((list) => listWithNames(list, fullCatalog)));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * GET single list
 *
 * Note: We verify the list belongs to the current user (ownership check)
 */
app.get('/api/lists/:id', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  const userId = authenticatedUser(req).id;
  try {
    const list = await prisma.list.findFirst({
      where: {
        id: parseInt(String(req.params.id)),
        userId, // Must belong to this user
      },
      include: listInclude(userId, fullCatalog),
    });
    if (!list) {
      return res.status(404).json({ error: 'List not found' });
    }
    res.json(listWithNames(list, fullCatalog));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * CREATE new list
 *
 * The userId is set from the authenticated user, not from the request body.
 * This prevents users from creating lists for other users.
 */
app.post('/api/lists', requireAuth, async (req, res) => {
  try {
    const { name, description, color, isPublic }: ListFields = req.body;
    const list = await prisma.list.create({
      data: {
        userId: authenticatedUser(req).id, // Always use authenticated user's ID
        name,
        description,
        color,
        isPublic: isPublic || false,
      },
      include: { listPlants: true },
    });
    res.json(list);
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * UPDATE list
 *
 * First verifies ownership, then updates.
 */
app.put('/api/lists/:id', requireAuth, async (req, res) => {
  try {
    // Verify ownership
    const existingList = await prisma.list.findFirst({
      where: {
        id: parseInt(String(req.params.id)),
        userId: authenticatedUser(req).id,
      },
    });

    if (!existingList) {
      return res.status(404).json({ error: 'List not found' });
    }

    const { name, description, color, isPublic }: ListFields = req.body;
    const list = await prisma.list.update({
      where: { id: parseInt(String(req.params.id)) },
      data: { name, description, color, isPublic },
    });
    res.json(list);
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * DELETE list
 *
 * Only allows deleting lists you own, and not default lists.
 */
app.delete('/api/lists/:id', requireAuth, async (req, res) => {
  try {
    // Verify ownership and not default
    const existingList = await prisma.list.findFirst({
      where: {
        id: parseInt(String(req.params.id)),
        userId: authenticatedUser(req).id,
      },
    });

    if (!existingList) {
      return res.status(404).json({ error: 'List not found' });
    }

    if (existingList.isDefault) {
      return res.status(400).json({ error: 'Cannot delete default lists' });
    }

    await prisma.list.delete({
      where: { id: parseInt(String(req.params.id)) },
    });
    res.json({ message: 'List deleted' });
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// ===== LIST PLANTS =====
// Managing plants within lists - all require auth and ownership verification

/**
 * ADD a UserPlant to a list
 *
 * :userPlantId is the ID of the UserPlant record — not a catalog Plant ID.
 * The frontend is responsible for creating/finding the UserPlant first.
 */
app.post('/api/lists/:listId/user-plants/:userPlantId', requireAuth, async (req, res) => {
  const userId = authenticatedUser(req).id;
  try {
    const listId = parseInt(String(req.params.listId));
    const userPlantId = parseInt(String(req.params.userPlantId));

    const list = await prisma.list.findFirst({
      where: { id: listId, userId },
    });
    if (!list) return res.status(404).json({ error: 'List not found' });

    // Verify the UserPlant belongs to this user
    const userPlant = await prisma.userPlant.findFirst({
      where: { id: userPlantId, userId },
    });
    if (!userPlant) return res.status(404).json({ error: 'UserPlant not found' });

    const existingEntry = await prisma.listPlant.findUnique({
      where: { listId_userPlantId: { listId, userPlantId } },
    });

    const listPlant = await prisma.listPlant.upsert({
      where: { listId_userPlantId: { listId, userPlantId } },
      update: {},
      create: { listId, userPlantId },
    });

    // Track popularity: if adding to "My Collection" for the first time
    if (list.name === 'My Collection' && !existingEntry && userPlant.catalogPlantId) {
      await prisma.plant.update({
        where: { id: userPlant.catalogPlantId },
        data: { collectionCount: { increment: 1 }, lastCollected: new Date() },
      });
    }

    res.json({ ...listPlant, userPlant });
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * UPDATE notes on a UserPlant
 *
 * Notes live on UserPlant, not ListPlant. :userPlantId identifies which plant.
 */
app.put('/api/user-plants/:userPlantId/notes', requireAuth, async (req, res) => {
  try {
    const userPlantId = parseInt(String(req.params.userPlantId));
    const { notes }: { notes?: string | null } = req.body;

    const userPlant = await prisma.userPlant.findFirst({
      where: { id: userPlantId, userId: authenticatedUser(req).id },
    });
    if (!userPlant) return res.status(404).json({ error: 'UserPlant not found' });

    const updated = await prisma.userPlant.update({
      where: { id: userPlantId },
      data: { customNotes: notes },
    });
    res.json(updated);
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * REMOVE a UserPlant from a list
 *
 * Deletes the ListPlant entry. The UserPlant itself is preserved.
 * If removing from "My Collection", decrements the catalog plant's popularity count.
 */
app.delete('/api/lists/:listId/user-plants/:userPlantId', requireAuth, async (req, res) => {
  const userId = authenticatedUser(req).id;
  try {
    const listId = parseInt(String(req.params.listId));
    const userPlantId = parseInt(String(req.params.userPlantId));

    const list = await prisma.list.findFirst({
      where: { id: listId, userId },
    });
    if (!list) return res.status(404).json({ error: 'List not found' });

    const userPlant = await prisma.userPlant.findFirst({
      where: { id: userPlantId, userId },
    });
    if (!userPlant) return res.status(404).json({ error: 'UserPlant not found' });

    const existingEntry = await prisma.listPlant.findUnique({
      where: { listId_userPlantId: { listId, userPlantId } },
    });

    await prisma.listPlant.deleteMany({ where: { listId, userPlantId } });

    if (list.name === 'My Collection' && existingEntry && userPlant.catalogPlantId) {
      await prisma.plant.update({
        where: { id: userPlant.catalogPlantId },
        data: { collectionCount: { decrement: 1 } },
      });
      await prisma.plant.updateMany({
        where: { id: userPlant.catalogPlantId, collectionCount: { lt: 0 } },
        data: { collectionCount: 0 },
      });
    }

    res.json({ message: 'Plant removed from list' });
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// ===== USER PLANTS =====

/**
 * GET all UserPlants for the current user
 */
app.get('/api/user-plants', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  try {
    const userPlants = await prisma.userPlant.findMany({
      where: { userId: authenticatedUser(req).id },
      include: userPlantInclude(fullCatalog),
      orderBy: { createdAt: 'asc' },
    });
    res.json(userPlants.map((row) => userPlantWithNames(row, fullCatalog)));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * CREATE a UserPlant
 * { catalogPlantId } → links to catalog variety (find-or-creates to avoid duplicates)
 * { customName, ... } → fully custom entry
 */
app.post('/api/user-plants', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  const userId = authenticatedUser(req).id;
  try {
    const {
      catalogPlantId,
      customName,
      customHybridizer,
      customBlossom,
      customFoliage,
      customHabit,
      customNotes,
      dateAcquired,
      sourceNotes,
    }: UserPlantInput = req.body;

    if (catalogPlantId) {
      const existing = await prisma.userPlant.findFirst({
        where: { userId, catalogPlantId: parseInt(String(catalogPlantId)) },
        include: userPlantInclude(fullCatalog),
      });
      if (existing) return res.json(userPlantWithNames(existing, fullCatalog));
      const published = await prisma.plant.findUnique({
        where: { id: parseInt(String(catalogPlantId)), ...publishedPlant },
        select: { id: true },
      });
      if (!published) return res.status(404).json({ error: 'Plant not found' });
    }

    const userPlant = await prisma.userPlant.create({
      data: {
        userId,
        catalogPlantId: catalogPlantId ? parseInt(String(catalogPlantId)) : null,
        customName,
        customHybridizer,
        customBlossom,
        customFoliage,
        customHabit,
        customNotes,
        dateAcquired,
        sourceNotes,
      },
      include: userPlantInclude(fullCatalog),
    });

    res.json(userPlantWithNames(userPlant, fullCatalog));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * UPDATE a UserPlant (notes, acquisition date, custom fields)
 */
app.put('/api/user-plants/:id', requireAuth, async (req, res) => {
  const fullCatalog = req.fullCatalog === true;
  try {
    const userPlantId = parseInt(String(req.params.id));
    const existing = await prisma.userPlant.findFirst({
      where: { id: userPlantId, userId: authenticatedUser(req).id },
    });
    if (!existing) return res.status(404).json({ error: 'UserPlant not found' });

    const {
      customName,
      customHybridizer,
      customBlossom,
      customFoliage,
      customHabit,
      customNotes,
      dateAcquired,
      sourceNotes,
    }: UserPlantInput = req.body;

    const updated = await prisma.userPlant.update({
      where: { id: userPlantId },
      data: {
        customName,
        customHybridizer,
        customBlossom,
        customFoliage,
        customHabit,
        customNotes,
        dateAcquired,
        sourceNotes,
      },
      include: userPlantInclude(fullCatalog),
    });
    res.json(userPlantWithNames(updated, fullCatalog));
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

/**
 * DELETE a UserPlant — cascades from all lists automatically
 */
app.delete('/api/user-plants/:id', requireAuth, async (req, res) => {
  try {
    const userPlantId = parseInt(String(req.params.id));
    const existing = await prisma.userPlant.findFirst({
      where: { id: userPlantId, userId: authenticatedUser(req).id },
    });
    if (!existing) return res.status(404).json({ error: 'UserPlant not found' });

    await prisma.userPlant.delete({ where: { id: userPlantId } });
    res.json({ message: 'UserPlant deleted' });
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// ===== PLANT PHOTOS =====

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

/**
 * UPLOAD photo for a plant
 *
 * Accepts multipart form data with an image file.
 * Creates main (1024px) and thumbnail (300x300) versions.
 * Uploads to object storage and creates PlantPhoto record.
 */
app.post(
  '/api/plants/:plantId/photos/upload',
  requireAuth,
  allowUpload,
  upload.single('photo'),
  async (req, res) => {
    try {
      const plantId = parseInt(String(req.params.plantId));

      if (!req.file) {
        return res.status(400).json({ error: 'No image file provided' });
      }

      // Defense in depth: client also gates submit, but trust nothing from client.
      // Boolean parsed from multipart form data may arrive as string 'true'.
      const affirmed = req.body.affirmedOwnWork === true || req.body.affirmedOwnWork === 'true';
      if (!affirmed) {
        return res.status(400).json({ error: 'You must affirm this is your own photo to upload.' });
      }

      // Check if object storage is configured
      if (!storageConfigured && !useLocalMedia) {
        return res.status(500).json({ error: 'Image upload not configured' });
      }

      // Verify plant exists
      const plant = await prisma.plant.findUnique({
        where: { id: plantId, ...publishedPlant },
        select: { primaryPhotoId: true },
      });

      if (!plant) {
        return res.status(404).json({ error: 'Plant not found' });
      }

      // Generate unique ID for this photo
      const photoId = randomUUID();
      const baseKey = `user-photos/${plantId}/${photoId}`;

      // Upload main and thumbnail versions
      const urls = await uploadImageVersions(req.file.buffer, baseKey);

      // Create photo record
      const photo = await prisma.$transaction(async (tx) => {
        const created = await tx.plantPhoto.create({
          data: {
            plantId,
            userId: authenticatedUser(req).id,
            imageUrl: urls.main,
            thumbnailUrl: urls.thumb,
            caption: req.body.caption || null,
            source: 'USER',
          },
        });
        // If the plant has no primary yet, point it at this new photo so the
        // catalog grid has something to render.
        if (plant.primaryPhotoId === null) {
          await tx.plant.update({
            where: { id: plantId },
            data: { primaryPhotoId: created.id },
          });
        }
        return created;
      });

      res.json(photo);
    } catch (error) {
      if (error instanceof InvalidImageError) {
        return res.status(422).json({ error: 'Try a JPEG, PNG or WebP photo under 50 megapixels.' });
      }
      console.error('Photo upload error:', error);
      res.status(500).json({ error: 'Failed to upload photo' });
    }
  },
);

/**
 * UPLOAD an archive photo (admin only).
 *
 * Used for historical / permissioned photos where the photographer is not
 * the uploader. Requires photographerName + attributionNote (free text).
 */
app.post(
  '/api/admin/photos/archive',
  ...requireAdmin,
  allowUpload,
  upload.single('photo'),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No image file provided' });
      }
      const {
        plantId,
        photographerName,
        attributionNote,
        caption,
      }: {
        plantId?: string;
        photographerName?: string;
        attributionNote?: string;
        caption?: string;
      } = req.body;
      if (!plantId) return res.status(400).json({ error: 'plantId is required' });
      if (!photographerName || !photographerName.trim()) {
        return res.status(400).json({ error: 'photographerName is required for archive uploads' });
      }
      if (!attributionNote || !attributionNote.trim()) {
        return res.status(400).json({ error: 'attributionNote is required for archive uploads' });
      }

      if (!storageConfigured && !useLocalMedia) {
        return res.status(500).json({ error: 'Image upload not configured' });
      }

      const plantIdInt = parseInt(plantId);
      const plant = await prisma.plant.findUnique({ where: { id: plantIdInt } });
      if (!plant) return res.status(404).json({ error: 'Plant not found' });

      const photoId = randomUUID();
      const baseKey = `archive-photos/${plantIdInt}/${photoId}`;
      const urls = await uploadImageVersions(req.file.buffer, baseKey);

      const photo = await prisma.$transaction(async (tx) => {
        const created = await tx.plantPhoto.create({
          data: {
            plantId: plantIdInt,
            userId: authenticatedUser(req).id, // uploader provenance, NOT photographer credit
            imageUrl: urls.main,
            thumbnailUrl: urls.thumb,
            caption: caption || null,
            source: 'ARCHIVE',
            photographerName: photographerName.trim(),
            attributionNote: attributionNote.trim(),
          },
        });
        if (plant.primaryPhotoId === null) {
          await tx.plant.update({
            where: { id: plantIdInt },
            data: { primaryPhotoId: created.id },
          });
        }
        return created;
      });

      res.json({ id: photo.id });
    } catch (error) {
      if (error instanceof InvalidImageError) {
        return res.status(422).json({ error: 'Try a JPEG, PNG or WebP photo under 50 megapixels.' });
      }
      console.error('Archive photo upload error:', error);
      res.status(500).json({ error: 'Failed to upload archive photo' });
    }
  },
);

/**
 * Set the primary (cover) photo for a plant.
 * Body: { photoId }
 */
app.patch('/api/plants/:id/primary-photo', requireAuth, async (req, res) => {
  try {
    const plantId = parseInt(String(req.params.id));
    const { photoId }: { photoId?: string | number } = req.body;
    if (!photoId) return res.status(400).json({ error: 'photoId is required' });

    const plant = await prisma.plant.findUnique({ where: { id: plantId } });
    if (!plant) return res.status(404).json({ error: 'Plant not found' });

    if (!canSetCoverPhoto(authenticatedUser(req), plant)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Confirm the photo belongs to this plant
    const photo = await prisma.plantPhoto.findUnique({
      where: { id: parseInt(String(photoId)) },
      select: { id: true, plantId: true },
    });
    if (!photo || photo.plantId !== plantId) {
      return res.status(400).json({ error: 'Photo does not belong to this plant' });
    }

    const updated = await prisma.plant.update({
      where: { id: plantId },
      data: { primaryPhotoId: parseInt(String(photoId)) },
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
    if (!Number.isSafeInteger(photoId) || photoId <= 0)
      return res.status(400).json({ error: 'Invalid photo ID' });
    const photo = await prisma.plantPhoto.findUnique({
      where: { id: photoId },
      select: { id: true, plantId: true, userId: true, source: true, imageUrl: true, thumbnailUrl: true },
    });
    if (!photo) return res.status(404).json({ error: 'Photo not found' });
    if (!canDeletePhoto(authenticatedUser(req), photo)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const urls = photo.thumbnailUrl ? [photo.imageUrl, photo.thumbnailUrl] : [photo.imageUrl];
    const shared = await prisma.plantPhoto.findMany({
      where: { id: { not: photoId }, OR: [{ imageUrl: { in: urls } }, { thumbnailUrl: { in: urls } }] },
      select: { imageUrl: true, thumbnailUrl: true },
    });
    const retained = new Set(
      shared.flatMap(({ imageUrl, thumbnailUrl }) => (thumbnailUrl ? [imageUrl, thumbnailUrl] : [imageUrl])),
    );
    // Keep the references for a retry until both storage operations succeed.
    await deletePhotoFiles(photo, retained);
    await prisma.plantPhoto.delete({ where: photo });
    res.json({ message: 'Photo deleted' });
  } catch {
    res.status(500).json({ error: 'Request failed' });
  }
});

// ===== REVIEWS =====

// GET reviews for a plant
app.get('/api/plants/:plantId/reviews', requireAuth, async (req, res) => {
  const reviews = await prisma.review.findMany({
    where: { plantId: parseInt(String(req.params.plantId)), plant: publishedPlant },
    select: reviewSelect,
    orderBy: { createdAt: 'desc' },
  });
  res.json(reviews);
});

// CREATE review
app.post('/api/plants/:plantId/reviews', requireAuth, async (req, res) => {
  const plantId = parseInt(String(req.params.plantId));
  const { userName, rating, title, content }: ReviewInput = req.body;
  const plant = await prisma.plant.findUnique({
    where: { id: plantId, ...publishedPlant },
    select: { id: true },
  });
  if (!plant) return res.status(404).json({ error: 'Plant not found' });
  const review = await prisma.review.create({
    select: reviewSelect,
    data: {
      plantId,
      userId: authenticatedUser(req).id,
      userName,
      rating,
      title,
      content,
    },
  });
  res.json(review);
});

// UPDATE review
app.put('/api/reviews/:id', requireAuth, async (req, res) => {
  const { rating, title, content }: Partial<ReviewInput> = req.body;
  const review = await prisma.review.update({
    where: { id: parseInt(String(req.params.id)), userId: authenticatedUser(req).id },
    select: reviewSelect,
    data: { rating, title, content },
  });
  res.json(review);
});

// DELETE review
app.delete('/api/reviews/:id', requireAuth, async (req, res) => {
  await prisma.review.delete({
    where: { id: parseInt(String(req.params.id)), userId: authenticatedUser(req).id },
  });
  res.json({ message: 'Review deleted' });
});

// ===== ADMIN =====

/**
 * Admin stats cache
 * Stores computed statistics with a timestamp for cache invalidation
 */
const adminStatsCache: { data: AdminStats | null; timestamp: number | null; CACHE_TTL: number } = {
  data: null,
  timestamp: null,
  CACHE_TTL: 60 * 60 * 1000, // 1 hour in milliseconds
};

/**
 * GET /api/admin/stats - Get admin dashboard statistics
 *
 * Returns cached statistics about the catalog:
 * - Color popularity in user collections (pie chart data)
 * - Total users, total plants collected
 *
 * Caches results for 1 hour to avoid expensive queries.
 */
app.get('/api/admin/stats', ...requireAdmin, async (req, res) => {
  try {
    const now = Date.now();

    // Return cached data if still valid
    if (
      adminStatsCache.data &&
      adminStatsCache.timestamp &&
      now - adminStatsCache.timestamp < adminStatsCache.CACHE_TTL
    ) {
      return res.json({
        ...adminStatsCache.data,
        cached: true,
        cachedAt: new Date(adminStatsCache.timestamp).toISOString(),
      });
    }

    // Compute fresh stats

    // 1. Color popularity in collections (only "My Collection" lists)
    const colorTags = await prisma.tag.findMany({
      where: { category: 'color' },
      select: {
        name: true,
        displayName: true,
        color: true,
        plantTags: {
          where: {
            plant: {
              userPlants: {
                some: {
                  listEntries: {
                    some: {
                      list: { name: 'My Collection' },
                    },
                  },
                },
              },
            },
          },
          select: { plantId: true },
        },
      },
    });

    // Count unique plants per color in collections
    const collectionColorCounts = colorTags.map((tag) => ({
      name: tag.name,
      displayName: tag.displayName,
      color: tag.color,
      count: new Set(tag.plantTags.map((pt) => pt.plantId)).size,
    }));

    // 1b. Color distribution in the entire catalog (for comparison)
    const catalogColorTags = await prisma.tag.findMany({
      where: { category: 'color' },
      select: {
        name: true,
        displayName: true,
        color: true,
        plantTags: {
          select: { plantId: true },
        },
      },
    });

    // Count unique plants per color in catalog
    const catalogColorCounts = catalogColorTags.map((tag) => ({
      name: tag.name,
      count: new Set(tag.plantTags.map((pt) => pt.plantId)).size,
    }));

    // Calculate totals for percentage computation
    const totalCollectedByColor = collectionColorCounts.reduce((sum, c) => sum + c.count, 0);
    const totalCatalogByColor = catalogColorCounts.reduce((sum, c) => sum + c.count, 0);

    // Build combined color stats with collection index
    const colorStats = collectionColorCounts
      .map((collected) => {
        const catalog = catalogColorCounts.find((c) => c.name === collected.name);
        const catalogCount = catalog?.count || 0;

        // Calculate percentages
        const collectionPct = totalCollectedByColor > 0 ? (collected.count / totalCollectedByColor) * 100 : 0;
        const catalogPct = totalCatalogByColor > 0 ? (catalogCount / totalCatalogByColor) * 100 : 0;

        // Collection index: ratio of collection % to catalog %
        // > 1 means over-collected, < 1 means under-collected
        const collectionIndex = catalogPct > 0 ? collectionPct / catalogPct : 0;

        return {
          name: collected.name,
          displayName: collected.displayName,
          color: collected.color,
          count: collected.count, // Plants of this color in collections
          catalogCount, // Plants of this color in catalog
          collectionPct: Math.round(collectionPct * 10) / 10,
          catalogPct: Math.round(catalogPct * 10) / 10,
          collectionIndex: Math.round(collectionIndex * 100) / 100,
        };
      })
      .filter((tag) => tag.count > 0 || tag.catalogCount > 0)
      .sort((a, b) => b.count - a.count);

    // 2. Total users
    const totalUsers = await prisma.user.count();

    // 3. Total plants in collections
    const totalCollectedPlants = await prisma.listPlant.count({
      where: {
        list: { name: 'My Collection' },
      },
    });

    // 4. Total catalog plants
    const totalCatalogPlants = await prisma.plant.count();

    // 5. Sticktite varieties by registration year
    const sticktitePlants = await prisma.plant.findMany({
      where: {
        blossom: { contains: 'sticktite', mode: 'insensitive' },
        regDate: { not: null },
      },
      select: { regDate: true },
    });

    const yearCounts: Record<number, number> = {};
    for (const { regDate } of sticktitePlants) {
      const match = regDate?.match(/\d{4}/);
      if (!match) continue;
      const year = parseInt(match[0], 10);
      if (year < 1900 || year > new Date().getFullYear()) continue;
      yearCounts[year] = (yearCounts[year] || 0) + 1;
    }
    const sticktiteYearStats = Object.entries(yearCounts)
      .map(([year, count]) => ({ year: parseInt(year, 10), count }))
      .sort((a, b) => a.year - b.year);

    // Build stats object
    const stats = {
      colorStats,
      totalUsers,
      totalCollectedPlants,
      totalCatalogPlants,
      sticktiteYearStats,
      computedAt: new Date().toISOString(),
    };

    // Update cache
    adminStatsCache.data = stats;
    adminStatsCache.timestamp = now;

    res.json({ ...stats, cached: false });
  } catch (error) {
    console.error('Error fetching admin stats:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

/**
 * POST /api/admin/stats/refresh - Force refresh of admin stats cache
 */
app.post('/api/admin/stats/refresh', ...requireAdmin, async (req, res) => {
  adminStatsCache.data = null;
  adminStatsCache.timestamp = null;
  res.json({ message: 'Stats cache cleared' });
});

// Avoid exposing Prisma errors, query arguments or stack traces to clients.
const handleError: express.ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Image too large' });
  if (error.code === 'P2025') return res.status(404).json({ error: 'Record not found' });
  res.status(error.status || 500).json({ error: 'Request failed' });
};
app.use(handleError);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3001);
  const server = app.listen(port, hosted ? '0.0.0.0' : '127.0.0.1', (error) => {
    if (error) throw error;
    const address = server.address();
    if (address && typeof address !== 'string') console.log(`Server listening on port ${address.port}`);
  });
  process.once('SIGTERM', () => server.close(() => prisma.$disconnect()));
}
