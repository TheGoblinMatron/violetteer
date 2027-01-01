import type { PrismaClient, GrowerNameReview } from '@prisma/client';
import type { Express } from 'express';
import type { ReviewRecord } from '../server/lib/nameReviews.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewItems, saveReview, registerNameReviewRoutes } from '../server/lib/nameReviews.ts';
import { withNames } from '../server/lib/catalogNames.ts';
import { labelLines, matchName, searchKey, labelCsv } from '../shared/cultivarNames.ts';

const source = Object.freeze({
  id: 1,
  hybridizer: null,
  recNum: 16809,
  name: 'ЕК-Белыи Танец',
  alias: 'EK-Belyi Tanets',
  regNum: '10170',
  engTrans: 'Possibly: White Dance',
});

function fixture() {
  const nameReviews: (ReviewRecord['nameReviews'][number] & { reviewerId: string })[] = [];
  const record: ReviewRecord = { ...source, nameReviews };
  const db = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        plant: { findUnique: async () => record },
        growerNameReview: {
          create: async ({ data }: { data: GrowerNameReview & { reviewerId: string } }) =>
            nameReviews.unshift({
              ...data,
              reviewer: { username: data.reviewerId, name: null },
              reviewedAt: new Date(),
            }),
        },
      }),
  };
  const save = (item: ReturnType<typeof reviewItems>[number], value: unknown) => {
    const input = {
      source: item.source,
      revision: item.revision,
      value,
      name: 'Changed',
      reviewerId: 'other',
    };
    return saveReview(db as unknown as PrismaClient, 1, item.kind, input, 'admin');
  };
  return { record, save, nameReviews };
}

test('only conflicts and tentative translations enter the queue', () => {
  const { record } = fixture();
  const [spelling, translation] = reviewItems(record);
  assert.deepEqual(spelling.options, ['ЕК-Белыи Танец', 'ЕК-Белый Танец']);
  assert.deepEqual(translation.options, ['White Dance']);
  assert.deepEqual(reviewItems({ ...record, name: spelling.options[1], engTrans: 'White Dance' }), []);
});

test('independent approvals project into labels and search without changing the source or exposing history', async () => {
  const { record, save, nameReviews } = fixture();
  const [spelling, translation] = reviewItems(record);
  const { items } = await save(spelling, spelling.options[1]);
  assert.equal(items[1].approved, null);
  assert.equal(items[1].context?.reviewed, true);
  const { names } = await save(translation, '  White Waltz  ');
  const plant = withNames(record);
  const { nameReviews: _history, ...fields } = record;
  assert.deepEqual(fields, source);
  assert.equal(nameReviews[0].reviewerId, 'admin');
  assert.deepEqual(plant.names, names);
  assert.ok(!('nameReviews' in plant));
  assert.ok(!JSON.stringify(plant).includes('admin'));
  const selected = { english: true, cyrillic: true };
  assert.deepEqual(labelLines(plant, selected), [source.alias, spelling.options[1], 'White Waltz']);
  assert.ok(labelCsv([plant], selected, 'base').endsWith('ЕК-Белый Танец,White Waltz'));
  for (const text of [...spelling.options, 'White Waltz'])
    assert.equal(matchName(plant, searchKey(text))?.rank, 0);
  assert.equal(matchName(plant, searchKey('White Dance')), null);
});

test('later corrections keep history and a changed proposal reopens the decision', async () => {
  const { record, save } = fixture();
  const original = reviewItems(record)[1];
  const { items } = await save(original, 'White Dance');
  await assert.rejects(save(original, 'Stale'), { status: 409 });
  await assert.rejects(save(items[1], 'White Dance'), { status: 400 });
  const revised = await save(items[1], 'White Waltz');
  assert.deepEqual(
    revised.items[1].history.map((row) => row.value),
    ['White Waltz', 'White Dance'],
  );
  record.engTrans = 'Possibly: Dance in White';
  assert.equal(reviewItems(record)[1].approved, null);
  await assert.rejects(save(revised.items[1], 'Outdated'), { status: 409 });
  assert.equal(withNames(record).names?.additional[1].suggested, true);
  assert.equal(record.nameReviews.length, 2);
});

test('invalid language, empty values, multiline names and nonproposals cannot be approved', async () => {
  const { record, save } = fixture();
  const [spelling, translation] = reviewItems(record);
  await assert.rejects(save(spelling, 'Latin'), { status: 400 });
  for (const value of [
    null,
    '',
    ' ',
    'Танец',
    'Possibly: Waltz',
    'White\nDance',
    '=Formula',
    'a'.repeat(151),
  ]) {
    await assert.rejects(save(translation, value), { status: 400 });
  }
  record.engTrans = 'White Dance';
  await assert.rejects(save(translation, 'New'), { status: 404 });
  assert.equal(record.nameReviews.length, 0);
});

test('both name review routes require the admin middleware', () => {
  const routes: unknown[][] = [];
  function guard() {}
  registerNameReviewRoutes(
    {
      get: (...args: unknown[]) => routes.push(args),
      post: (...args: unknown[]) => routes.push(args),
    } as unknown as Express,
    {} as PrismaClient,
    guard,
  );
  assert.equal(routes.length, 2);
  for (const [, middleware] of routes) assert.equal(middleware, guard);
});
