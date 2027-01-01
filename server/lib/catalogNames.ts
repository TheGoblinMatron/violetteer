import type { Prisma, PrismaClient, GrowerNameReview, Plant } from '@prisma/client';
import type { NamedPlant, NameForm } from '../../shared/cultivarNames.ts';
import type { catalogReadSelect } from './catalog.ts';
import { readFileSync } from 'node:fs';
import { matchName, namesFor, searchKey } from '../../shared/cultivarNames.ts';

type SourcePlant = NamedPlant &
  Partial<Pick<Plant, 'recNum' | 'regNum' | 'alias' | 'engTrans'>> & {
    nameReviews?: Pick<GrowerNameReview, 'kind' | 'source' | 'value'>[];
  };

// Source cross-check only. RecNum never identifies a cultivar on its own.
const reference: Record<number, [string, string]> = JSON.parse(
  readFileSync(new URL('../data/first-class-names.json', import.meta.url), 'utf8'),
);

// Attested grower spellings are separate from the registry and from automatic proposals.
const growerSpellings = new Map([
  [
    '10693',
    {
      listing: 'RM-Korolevskie Kruzheva',
      text: 'РМ-Королевские Кружева',
      source: 'https://forum.domfialki.ru/viewtopic.php?t=1492',
    },
  ],
]);

function sourceNames<T extends SourcePlant>(plant: T): T & NamedPlant {
  const original = plant.recNum == null ? undefined : reference[plant.recNum];
  const grower = growerSpellings.get(plant.regNum ?? '');
  if (!original && !grower && !plant.alias && !plant.engTrans) return plant;

  let listing = plant.name;
  const additional: NameForm[] = [];
  const add = (
    kind: NameForm['kind'],
    text?: string | null,
    metadata: Omit<NameForm, 'kind' | 'text'> = {},
  ) => {
    if (!text || text === listing || additional.some((form) => form.text === text)) return;
    additional.push({ kind, text, ...metadata });
  };

  if (original && plant.alias === original[0] && /\p{Script=Cyrillic}/u.test(plant.name)) {
    // The prototype moved the First Class name to alias. Do not rewrite either field.
    listing = original[0];
    const variant = original[1] !== plant.name ? original[1] : undefined;
    add('cyrillic', plant.name, { suggested: true, variant });
  } else if (original && plant.name === original[0]) {
    add('cyrillic', original[1], { suggested: true });
  } else if (grower && plant.name === grower.listing) {
    add('cyrillic', grower.text, { source: grower.source });
  }

  if (plant.engTrans) {
    const text = plant.engTrans.replace(/^Possibly:\s*/i, '');
    add('english', text, { suggested: text !== plant.engTrans });
  }
  add('alias', plant.alias);
  return { ...plant, names: { listing, additional } };
}

// Only the most recent revision for a language can apply, and only while
// its source still matches. Admin history never enters a public response.
export const nameReviewSelect = {
  orderBy: { revision: 'desc' as const },
  select: { kind: true, value: true, source: true },
};

export function proposalSource(listing: string, form: NameForm) {
  if (!form.suggested || (form.kind === 'cyrillic' && !form.variant)) return null;
  return JSON.stringify([listing, form.text, form.variant ?? null]);
}

export function withNames<T extends SourcePlant>(record: T): Omit<T, 'nameReviews'> & NamedPlant {
  if (!record.nameReviews) return sourceNames(record);
  const { nameReviews, ...plant } = record;
  const projected = sourceNames(plant);
  if (!projected.names || !nameReviews.length) return projected;

  const { listing, additional } = projected.names;
  projected.names.additional = additional.map((form) => {
    const latest = nameReviews.find((review) => review.kind === form.kind);
    if (!latest || latest.source !== proposalSource(listing, form)) return form;
    const reviewed: NameForm = { kind: form.kind, text: latest.value, reviewed: true };
    // Handwritten labels may still carry either spelling. Keep these only as search keys.
    if (form.kind === 'cyrillic') {
      reviewed.searchAliases = [form.text, form.variant].filter(
        (text): text is string => text !== undefined && text !== latest.value,
      );
    }
    return reviewed;
  });
  return projected;
}

// Corrections to source listings need registry review. A regular edit must
// also preserve the Latin name stored in alias by the earlier conversion.
export function changesListing(current: SourcePlant, updates: Partial<SourcePlant>) {
  if ('recNum' in updates && updates.recNum !== current.recNum) return true;
  if (current.recNum == null && !current.regNum) return false;
  if ('name' in updates && updates.name !== current.name) return true;
  const converted = namesFor(withNames(current)).listing !== current.name;
  return converted && 'alias' in updates && updates.alias !== current.alias;
}

export function catalogResult<T extends SourcePlant>(record: T, full: boolean) {
  const plant = withNames(record);
  const { id, regNum } = plant;
  const name = namesFor(plant).listing;
  if (!full) return { id, name, regNum };
  const result = { ...plant, name };
  delete result.recNum;
  return result;
}

export function userPlantWithNames<T extends { catalogPlant: SourcePlant | null }>(row: T, full: boolean) {
  if (!row.catalogPlant) return row;
  return { ...row, catalogPlant: catalogResult(row.catalogPlant, full) };
}

export function listWithNames<
  T extends { listPlants: { userPlant: { catalogPlant: SourcePlant | null } }[] },
>(list: T, full = true) {
  return {
    ...list,
    listPlants: list.listPlants.map((entry) =>
      !entry.userPlant.catalogPlant
        ? entry
        : {
            ...entry,
            userPlant: userPlantWithNames(entry.userPlant, full),
          },
    ),
  };
}

// Search the compact name fields before pagination so a match in any script
// contributes once to the result count. Load photos and full records only for the page.
export async function findCatalogPage(
  db: Pick<PrismaClient, 'plant'>,
  {
    where,
    searchTerms,
    sortBy,
    orderBy,
    skip,
    limit,
    select,
    full,
  }: {
    where: Prisma.PlantWhereInput;
    searchTerms: string[];
    sortBy: string;
    orderBy?: Prisma.PlantOrderByWithRelationInput[];
    skip: number;
    limit: number;
    select: ReturnType<typeof catalogReadSelect>;
    full: boolean;
  },
) {
  if (!searchTerms.length && sortBy !== 'name') {
    const [plants, total] = await Promise.all([
      db.plant.findMany({ where, orderBy, skip, take: limit, select }),
      db.plant.count({ where }),
    ]);
    return { plants: plants.map((row) => catalogResult(row, full)), total };
  }

  const keys = searchTerms.map(searchKey);
  const rows = await db.plant.findMany({
    where,
    orderBy,
    select: {
      id: true,
      recNum: true,
      regNum: true,
      name: true,
      alias: true,
      engTrans: true,
      nameReviews: nameReviewSelect,
    },
  });
  const matches = rows.map(withNames).filter((row) => keys.every((key) => matchName(row, key)));
  if (sortBy === 'name') {
    const collator = new Intl.Collator('en', { sensitivity: 'base' });
    matches.sort((a, b) => collator.compare(namesFor(a).listing, namesFor(b).listing));
  }
  const ids = matches.slice(skip, skip + limit).map((row) => row.id);
  const page = await db.plant.findMany({ where: { ...where, id: { in: ids } }, select });
  const byId = new Map(page.map((plant) => [plant.id, catalogResult(plant, full)]));
  return { plants: ids.map((id) => byId.get(id)).filter((row) => row !== undefined), total: matches.length };
}
