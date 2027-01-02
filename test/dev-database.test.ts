import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { connect, createServer } from 'node:net';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { localTarget } from '../scripts/dev-database.ts';
import { isolatedDatabase } from './isolated-database.ts';

test('dev accepts direct local database URLs and preserves the selected schema', () => {
  for (const value of [
    'postgresql://dev:p%40ss@localhost:5432/violetteer',
    'postgres://127.0.0.1/dev-db',
    'postgresql://[::1]:5433/dev?schema=violet',
    'postgresql://dev@localhost/dev?host=%2Ftmp&schema=violet',
  ])
    assert.equal(localTarget(value, undefined)?.href, value);
});

test('dev refuses remote, ambiguous and production targets before connecting', () => {
  for (const value of [
    undefined,
    '',
    'invalid',
    'mysql://localhost/dev',
    'postgresql://localhost',
    'postgresql://db.example.com/dev',
    'postgres://10.1.2.3/dev',
    'postgresql://[2001:db8::1]/dev',
    'postgres://localhost.example.com/dev',
    'postgres://localhost@db.example.com/dev',
    'postgres://localhost,db.example.com/dev',
    'postgres://db.example.com/dev?host=/tmp',
    'postgres://localhost/dev?host=db.example.com',
    'postgres://localhost/dev?%68ost=db.example.com',
    'postgres://localhost/dev?host=/tmp&host=db.example.com',
    'postgres://localhost/dev?host=db.example.com&host=/tmp',
    'postgres://localhost/dev?hostaddr=192.0.2.1',
    'postgres://localhost/dev?service=remote',
    'postgres://localhost/dev?schema=public&options=remote',
    'postgres://localhost/dev?host=/tmp/../socket',
  ])
    assert.equal(localTarget(value, 'development'), null, value);
  assert.equal(localTarget('postgres://localhost/dev', 'production'), null);
});

const prepare = (url: string) =>
  promisify(execFile)(process.execPath, ['scripts/dev-database.ts'], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: url, NODE_ENV: 'development' },
    timeout: 30000,
  });

test('npm run dev refuses remote targets before invoking Prisma or starting the servers', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'violet-guard-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync('package.json', join(cwd, 'package.json'));
  symlinkSync(resolve('scripts'), join(cwd, 'scripts'), 'junction');
  mkdirSync(join(cwd, 'node_modules/.bin'), { recursive: true });
  writeFileSync(join(cwd, 'node_modules/.bin/prisma'), '#!/bin/sh\necho unexpected-prisma >&2\nexit 1\n', {
    mode: 0o755,
  });
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    DATABASE_URL: 'postgres://dev:secret@db.example.invalid/dev',
  };
  await assert.rejects(
    promisify(execFile)('npm', ['run', 'dev'], { cwd, env, timeout: 10000 }),
    (error: Error & { stdout: string; stderr: string }) => {
      assert.match(error.stderr, /Refusing automatic migration/);
      assert.doesNotMatch(error.stdout + error.stderr, /secret|db.example.invalid|unexpected-prisma|API: /);
      return true;
    },
  );
});

test(
  'dev rejects a forwarding port, upgrades a pre-sync checkout and can start again',
  {
    skip: process.env.CATALOG_ROUTE_TESTS !== '1',
  },
  async (t) => {
    const dir = isolatedDatabase(t, { migrate: false });
    const url = process.env.DATABASE_URL!;
    const sql = (query: string) =>
      execFileSync('psql', [url, '-AtX', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8' }).trim();

    // Forward loopback TCP to the disposable Unix socket, never to a real remote host.
    const proxy = createServer((client) => {
      const db = connect(join(dir, '.s.PGSQL.5432'));
      client.pipe(db).pipe(client);
    });
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    try {
      const address = proxy.address();
      assert.ok(address && typeof address !== 'string');
      await assert.rejects(
        prepare(`postgres://violet@127.0.0.1:${address.port}/postgres`),
        /Refusing automatic migration/,
      );
      assert.equal(sql("SELECT to_regclass('_prisma_migrations') IS NULL"), 't');
    } finally {
      proxy.close();
    }

    // Only the temporary checkout sees the earlier migration history.
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'junction');
    cpSync('prisma.config.ts', join(dir, 'prisma.config.ts'));
    for (const file of ['schema.prisma', 'database-url.ts', 'migrations']) {
      cpSync(join('prisma', file), join(dir, 'prisma', file), {
        recursive: true,
        filter: (path) =>
          !/migrations\/\d/.test(path) || path < 'prisma/migrations/20270101000000_offline_sync',
      });
    }
    execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], { cwd: dir });
    const revision = `SELECT to_regclass('"SyncRevision"') IS NULL`;
    assert.equal(sql(revision), 't');
    sql(`INSERT INTO "User" (id,email,"updatedAt") VALUES
      ('old','old@example.invalid',now()), ('missing','missing@example.invalid',now());
      INSERT INTO "List" ("userId",name,"isPublic",description,"updatedAt") VALUES
      ('old','Wishlist',true,'keep',now()), ('missing','My Wishlist',false,'separate',now())`);
    const original = sql(`SELECT id FROM "List" WHERE name = 'Wishlist'`);
    await prepare(url);
    const id = sql('SELECT revision FROM "SyncRevision" WHERE id = 1');
    assert.ok(id);
    await prepare(url);
    assert.equal(sql('SELECT revision FROM "SyncRevision" WHERE id = 1'), id);
    assert.equal(
      sql(`SELECT id FROM "List" WHERE name='Wishlist' AND "isPublic" AND description='keep'`),
      original,
    );
    assert.equal(sql(`SELECT count(*) FROM "List" WHERE "userId"='missing' AND NOT "isPublic"`), '2');
    sql(`INSERT INTO "User" (id,email,"updatedAt") VALUES ('new','new@example.invalid',now())`);
    assert.equal(sql(`SELECT count(*) FROM "List" WHERE name='Wishlist'`), '3');
    for (const statement of [
      `UPDATE "List" SET name='Other' WHERE name='Wishlist'`,
      `DELETE FROM "List" WHERE "userId"='missing'`,
      `UPDATE "List" SET "userId"='new' WHERE id=${original}`,
      `INSERT INTO "List" ("userId",name,"updatedAt") VALUES ('new','Wishlist',now())`,
    ])
      assert.throws(() => sql(statement), /Cannot remove or reassign Wishlist|duplicate key/);
    assert.throws(() => sql('TRUNCATE "List" CASCADE'), /Cannot truncate lists/);
    assert.equal(sql(`SELECT count(*) FROM "List"`), '4');
    sql(`DELETE FROM "User" WHERE id='new'`);
    assert.equal(sql(`SELECT count(*) FROM "List" WHERE name='Wishlist'`), '2');
  },
);
