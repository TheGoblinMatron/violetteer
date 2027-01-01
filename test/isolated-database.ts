import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';

// Opt in with CATALOG_ROUTE_TESTS=1 npm test. Never use the caller's database,
// credentials, email, or storage. Only the new private directory is removed.
export function isolatedDatabase(t: test.TestContext, { migrate = true, preview = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'violet-'));
  const db = join(dir, 'db');
  t.after(() => {
    execFileSync('pg_ctl', ['-D', db, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true });
  });
  execFileSync('initdb', [
    '-D',
    db,
    '-U',
    'violet',
    '--auth-local=trust',
    '--auth-host=reject',
    '--no-locale',
    '--encoding=UTF8',
  ]);
  execFileSync('pg_ctl', ['-D', db, '-l', join(dir, 'pg.log'), '-o', `-F -h '' -k '${dir}'`, '-w', 'start']);
  const database = preview ? 'violetteer_preview' : 'postgres';
  if (preview) execFileSync('createdb', ['-h', dir, '-U', 'violet', database]);
  process.env.DATABASE_URL = `postgresql://violet@localhost/${database}?host=${encodeURIComponent(dir)}`;
  if (migrate) execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy']);
  return dir;
}
