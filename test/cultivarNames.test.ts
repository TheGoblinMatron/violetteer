import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { catalogReadSelect } from '../server/lib/catalog.ts';
import { changesListing, withNames, listWithNames, findCatalogPage } from '../server/lib/catalogNames.ts';
import { namesFor, searchKey, matchName, labelLines, labelCsv } from '../shared/cultivarNames.ts';

const converted = Object.freeze({
  id: 1,
  recNum: 16804,
  name: 'ЕК-21 Век',
  alias: 'EK-21 Vek',
  engTrans: 'EK-21st Century',
});
const example = withNames({
  id: 2,
  regNum: '10693',
  name: 'RM-Korolevskie Kruzheva',
  engTrans: 'RM-Royal Laces',
});
const both = { cyrillic: true, english: true };

test('conversion reference restores only known source pairings, without mutating catalog data', () => {
  const plant = withNames(converted);
  assert.equal(plant.name, converted.name);
  assert.equal(namesFor(plant).listing, 'EK-21 Vek');
  assert.equal(namesFor(plant).additional.length, 2);
  assert.equal(namesFor(withNames({ ...converted, alias: 'Other' })).listing, converted.name);
  assert.equal(namesFor(withNames({ ...converted, recNum: null })).listing, converted.name);
  assert.equal(namesFor(withNames({ ...example, name: 'Other', names: undefined })).additional.length, 1);
});

test('each proposal works with either a converted or an untouched source record', () => {
  const ref: Record<string, [string, string]> = JSON.parse(
    readFileSync(new URL('../server/data/first-class-names.json', import.meta.url), 'utf8'),
  );
  assert.equal(Object.keys(ref).length, 279);
  for (const [recNum, [latin, cyrillic]] of Object.entries(ref)) {
    for (const row of [{ name: latin }, { name: cyrillic, alias: latin }]) {
      const plant = withNames({ ...row, recNum: Number(recNum) });
      assert.equal(namesFor(plant).listing, latin);
      assert.equal(matchName(plant, searchKey(cyrillic))?.rank, 0);
      assert.deepEqual(labelLines(plant, both), [latin]);
    }
  }
});

test('case, punctuation, spacing and Cyrillic variants affect search only', () => {
  for (const query of ['рм королевские кружева', 'RM–Korolevskie Kruzheva', 'rm-royal laces']) {
    assert.equal(matchName(example, searchKey(query))?.rank, 0);
  }
  assert.equal(matchName(example, searchKey('КРУЖЕВА'))?.form?.kind, 'cyrillic');
  assert.equal(matchName(example, searchKey('royal'))?.form?.kind, 'english');
  assert.equal(matchName(example, searchKey('missing')), null);
  assert.equal(searchKey('Rob’s'), searchKey("ROB'S"));
  assert.equal(searchKey('ёлка'), searchKey('Елка'));
  const different = withNames({ id: 5, recNum: 16809, name: 'ЕК-Белыи Танец', alias: 'EK-Belyi Tanets' });
  const options = { 'suggested-cyrillic': true, variants: { 5: true } };
  assert.deepEqual(labelLines(different, options), ['EK-Belyi Tanets', '? ЕК-Белый Танец']);
  assert.ok(labelCsv([different], options, 'base').includes('? ЕК-Белый Танец'));
  assert.equal(matchName(different, searchKey('белый танец'))?.text, 'ЕК-Белый Танец');
  assert.equal(matchName(different, searchKey('белыи танец'))?.text, 'ЕК-Белыи Танец');
});

test('private names stay local and ordinary aliases do not become transliterations', () => {
  const privateEntry = { userPlant: { catalogPlant: null, customName: 'РМ-Лист' } };
  const list = listWithNames({ listPlants: [privateEntry, { userPlant: { catalogPlant: converted } }] });
  assert.equal(list.listPlants[0], privateEntry);
  const catalogPlant = list.listPlants[1].userPlant.catalogPlant;
  assert.ok(catalogPlant);
  assert.equal(namesFor(catalogPlant).listing, 'EK-21 Vek');
  const plant = withNames({ name: 'Example', alias: 'Other' });
  assert.equal(matchName(plant, searchKey('other'))?.form?.kind, 'alias');
  assert.deepEqual(labelLines(plant, both), ['Example']);
  assert.deepEqual(labelLines(plant, { alias: true }), ['Example', 'Other']);
});

test('label choices and UTF-8 CSV keep listing first and respect uncertainty', () => {
  const plant = withNames({ ...converted, engTrans: 'Possibly: Test' });
  assert.deepEqual(labelLines(plant, both), ['EK-21 Vek']);
  assert.deepEqual(labelLines(plant, { ...both, 'suggested-english': true }), ['EK-21 Vek', '? Test']);
  assert.deepEqual(labelLines(plant, { 'suggested-cyrillic': true, 'suggested-english': true }), [
    'EK-21 Vek',
    '? ЕК-21 Век',
    '? Test',
  ]);
  assert.deepEqual(labelLines(example, both), [
    'RM-Korolevskie Kruzheva',
    'РМ-Королевские Кружева',
    'RM-Royal Laces',
  ]);
  assert.deepEqual(labelLines(example, { english: true }), ['RM-Korolevskie Kruzheva', 'RM-Royal Laces']);
  const csv = labelCsv([plant, example, { name: 'NOID, "blue"' }], both, 'base');
  assert.match(csv, /^\uFEFFname,alias,description,url,cyrillic,englishTranslation/);
  assert.match(csv, /РМ-Королевские Кружева,RM-Royal Laces/);
  assert.match(csv, /"NOID, ""blue"""/);
  assert.doesNotMatch(csv, /Test|ЕК-21|undefined/);
});

test('AND across names, sorting and pagination operate on cultivars, not name rows', async () => {
  const data = [converted, { ...converted, id: 3 }, { id: 4, name: 'A' }];
  const db = {
    plant: {
      findMany: async ({ where }: { where: { id?: { in: number[] } } }) => {
        const ids = where.id?.in;
        return ids ? data.filter((row) => ids.includes(row.id)) : data;
      },
    },
  } as unknown as Parameters<typeof findCatalogPage>[0];
  const options = {
    searchTerms: ['век', 'Century'],
    sortBy: 'name',
    skip: 1,
    limit: 1,
    where: {},
    select: catalogReadSelect(false),
    full: false,
  };
  const result = await findCatalogPage(db, options);
  assert.equal(result.total, 2);
  assert.equal(result.plants[0]?.id, 3);
  const none = await findCatalogPage(db, { ...options, searchTerms: ['not here'] });
  assert.deepEqual(none, { plants: [], total: 0 });
});

test('routine edits cannot replace an imported name or its original Latin field', () => {
  assert.equal(changesListing(converted, { name: 'Changed' }), true);
  assert.equal(changesListing(converted, { alias: null }), true);
  assert.equal(changesListing(converted, { recNum: null }), true);
  assert.equal(changesListing(converted, { name: converted.name, alias: converted.alias }), false);
  assert.equal(changesListing(example, { name: 'RM-Royal Laces' }), true);
  assert.equal(changesListing(example, { engTrans: 'Another translation' }), false);
});
