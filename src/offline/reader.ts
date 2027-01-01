import type { Records } from '../../shared/offline.ts';
import type { Tag } from '../../shared/api.ts';
import { searchKey } from '../../shared/cultivarNames.ts';

const names = new Intl.Collator('en', { sensitivity: 'base' });
const split = (value: string | null) =>
  (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// Shared snapshot IDs survive a database migration. Numeric IDs are retained
// only for links and edits against the existing prototype routes.
export function createReader(data: Records, full: boolean) {
  const paid = full && data.catalog.full;
  const photos = new Map(((paid && data.photos?.items) || []).map((photo) => [photo.cultivar, photo]));
  const records = data.catalog.items.map((row) => {
    const { id, name, regNum, publicId, searchKeys, primaryPhoto } = row;
    const photo = photos.get(publicId);
    const plant = paid
      ? { ...row, primaryPhoto: primaryPhoto && primaryPhoto.publicId === photo?.publicId ? photo : null }
      : { id, name, regNum, recentRank: undefined, popularityRank: undefined, plantTags: undefined };
    return { plant, publicId, searchKeys, hasPhoto: Boolean(primaryPhoto) };
  });
  const byKey = new Map(records.map((r) => [r.publicId, r.plant]));
  const byId = new Map(records.map((r) => [r.plant.id, r.plant]));
  const users = data.collections.plants.map((row) => {
    const catalogPlant = (row.catalogPlant && byKey.get(row.catalogPlant.publicId)) || null;
    return { ...row, catalogPlant, catalogPlantId: catalogPlant?.id ?? null };
  });
  const personal = new Map(users.map((row) => [row.publicId, row]));
  const lists = [...data.collections.items, ...data.wishlist.items]
    .map((list) => ({
      ...list,
      listPlants: list.listPlants.map((entry) => {
        const userPlant = personal.get(entry.userPlant.publicId);
        if (!userPlant) throw new Error('Membership changed during sync');
        return { ...entry, userPlant, userPlantId: userPlant.id };
      }),
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt.localeCompare(b.createdAt));
  const tags = new Map<number, Tag & { plantCount: number }>();
  for (const { plant } of records) {
    for (const { tag } of plant.plantTags || []) {
      if (!tags.has(tag.id)) tags.set(tag.id, { ...tag, plantCount: 0 });
      tags.get(tag.id)!.plantCount++;
    }
  }

  function page(params: URLSearchParams) {
    const page = Math.max(1, Number(params.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || 50));
    const keys = split(params.get('search')).map(searchKey);
    const selected = split(params.get('tags')).map((t) => t.toLowerCase());
    const photosOnly = params.get('hasPhotos') === 'true';
    if (!paid && (selected.length || photosOnly)) return new Response(null, { status: 403 });
    const sort = paid ? params.get('sortBy') || 'popularity' : 'name';
    const rows = records.filter(
      ({ plant, searchKeys, hasPhoto }) =>
        (!photosOnly || hasPhoto) &&
        keys.every((key) => key && searchKeys.some((term) => term.includes(key))) &&
        selected.every((t) => plant.plantTags?.some(({ tag }) => tag.name === t)),
    );
    rows.sort(({ plant: a }, { plant: b }) => {
      if (sort === 'recent') return (a.recentRank ?? 0) - (b.recentRank ?? 0);
      if (sort === 'popularity') return (a.popularityRank ?? 0) - (b.popularityRank ?? 0);
      return names.compare(a.name, b.name) || a.id - b.id;
    });
    const plants = rows.slice((page - 1) * limit, page * limit).map((r) => r.plant);
    return Response.json({
      plants,
      page,
      limit,
      total: rows.length,
      totalPages: Math.ceil(rows.length / limit),
    });
  }

  return (path: string) => {
    const { pathname, searchParams } = new URL(path, 'https://local.invalid');
    if (pathname === '/api/plants') return page(searchParams);
    if (pathname === '/api/plants/all') return Response.json([...byId.values()]);
    if (pathname === '/api/lists') return Response.json(lists);
    if (pathname === '/api/user-plants') return Response.json(users);
    if (pathname === '/api/tags' && paid) {
      const category = searchParams.get('category');
      return Response.json(
        [...tags.values()]
          .filter((t) => !category || category === t.category)
          .sort((a, b) => a.category.localeCompare(b.category) || a.sortOrder - b.sortOrder),
      );
    }
    const match = pathname.match(/^\/api\/plants\/(\d+)(\/photos)?$/);
    if (!match) return null;
    const plant = byId.get(Number(match[1]));
    if (!plant) return new Response(null, { status: 404 });
    return Response.json(match[2] ? [] : plant);
  };
}
