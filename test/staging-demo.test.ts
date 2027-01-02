import { test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { isolatedDatabase } from './isolated-database.ts';
import { fixtures, seed } from '../scripts/staging-demo.ts';
import { photoKey } from '../server/lib/blob.ts';
test(
  'staging demo is additive, atomic on upload failure and safe to repeat',
  { skip: process.env.CATALOG_ROUTE_TESTS !== '1' },
  async (t) => {
    const host = isolatedDatabase(t);
    const db = new pg.Client({ host, user: 'violet', database: 'postgres' });
    await db.connect();
    try {
      const groups = process.env.DEMO_FIXTURES
        ? await fixtures(process.env.DEMO_FIXTURES)
        : Array.from({ length: 23 }, (_, i) => ({
            blossom: 'pink',
            foliage: 'green',
            images: Array.from({ length: i < 3 ? 5 : 1 }, (_, j) => [
              Buffer.from([i, j]),
              Buffer.from([j, i]),
            ]),
          }));
      await db.query(`insert into "Plant"(name,"updatedAt") values ('Existing fixture',now())`);
      const count = async () => (await db.query('select count(*)::int n from "Plant"')).rows[0].n;
      await assert.rejects(
        seed(db, groups, async () => {
          throw Error('simulated upload failure');
        }),
        /simulated/,
      );
      assert.equal(await count(), 1);
      const uploads = new Set<string>();
      assert.equal(
        await seed(db, groups, async (key) => {
          assert.match(key, photoKey);
          uploads.add(key);
        }),
        'created',
      );
      assert.equal(uploads.size, 70);
      assert.equal(await seed(db, groups, async () => assert.fail()), 'already present');
      assert.equal(await count(), 101);
      await db.query(`update "Plant" set name='Edited by tester' where name like 'Demo · %'`);
      await assert.rejects(
        seed(db, groups, async () => assert.fail()),
        /Partial or conflicting/,
      );
      assert.equal(await count(), 101);
    } finally {
      await db.end();
    }
  },
);
