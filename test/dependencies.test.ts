import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import Database from 'better-sqlite3';
import QRCode from 'qrcode';
import sharp from 'sharp';

test('Better Auth accepts the generated Prisma schema without a live database', async () => {
  // The adapter checks the generated client's model before serving requests.
  process.env.DATABASE_URL = 'postgresql://127.0.0.1:1/unused';
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex');
  process.env.RESEND_API_KEY = '';
  const { auth } = await import('../server/lib/auth.ts');
  const context = await auth.$context;
  assert.ok(context.checkSchema);
  await context.checkSchema();
  assert.equal(await auth.api.getSession({ headers: new Headers() }), null);
});

test('SQLite can read and write non-Latin cultivar names in memory', () => {
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE plants (name TEXT)');
    db.prepare('INSERT INTO plants VALUES (?)').run('Фиалка');
    assert.equal(db.prepare('SELECT name FROM plants').pluck().get(), 'Фиалка');
  } finally {
    db.close();
  }
});

test('QR generation and native WebP thumbnail processing work after install', async () => {
  const png = await QRCode.toBuffer('https://example.test/plant/1');
  const { info } = await sharp(png).resize(300, 300).webp().toBuffer({ resolveWithObject: true });
  assert.equal(info.format, 'webp');
  assert.equal(info.width, 300);
  assert.equal(info.height, 300);
});
