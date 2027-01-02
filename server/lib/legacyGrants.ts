import type { PrismaClient } from '@prisma/client';
import { timingSafeEqual } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

export const firstClassSource = 'first-class-provisional';
const appRoot = resolve(import.meta.dirname, '../..');

function outsideApp(path: string) {
  const fromRoot = relative(appRoot, path);
  return isAbsolute(fromRoot) || fromRoot.startsWith('..' + sep);
}

export async function privateSource(path: string | undefined) {
  if (!path || !isAbsolute(path) || !outsideApp(path)) return null;
  const resolved = await realpath(path);
  return outsideApp(resolved) ? resolved : null;
}

export function anniversary(start: Date) {
  const end = new Date(start);
  end.setUTCFullYear(start.getUTCFullYear() + 1);
  // Clamp a leap-day anniversary to the last day of February.
  if (end.getUTCMonth() !== start.getUTCMonth()) end.setUTCDate(0);
  return end;
}

// Each fixed-width record is YYMM followed by a space-padded word. The
// dates are authoritative even when a month is duplicated or skipped.
export function acceptsFirstClass(file: string, password: string, now: Date) {
  const data = file.replace(/\r?\n$/, '');
  if (!data.length || data.length % 16 !== 0) return null;
  if (!/^[a-z]{1,12}$/i.test(password)) return false;
  const supplied = Buffer.from(password.toLowerCase().padEnd(12));
  const current = now.getUTCFullYear() * 12 + now.getUTCMonth();
  let accepted = false;
  for (let i = 0; i < data.length; i += 16) {
    const record = data.slice(i, i + 16);
    if (!/^\d{2}(0[1-9]|1[0-2])[a-z]+ *$/i.test(record)) return null;
    const month = (2000 + Number(record.slice(0, 2))) * 12 + Number(record.slice(2, 4)) - 1;
    if (Math.abs(month - current) > 24) continue;
    if (timingSafeEqual(supplied, Buffer.from(record.slice(4).toLowerCase()))) accepted = true;
  }
  return accepted;
}

const unavailable = { status: 503, body: { error: 'First Class verification is unavailable.' } };
const alreadyClaimed = { status: 422, body: { error: 'This account already claimed its provisional year.' } };

export async function redeemFirstClass(
  db: PrismaClient,
  userId: string,
  input: unknown,
  path: string | undefined,
) {
  if (
    !input ||
    typeof input !== 'object' ||
    !('password' in input) ||
    typeof input.password !== 'string' ||
    Object.keys(input).length !== 1
  ) {
    return { status: 400, body: { error: 'Provide only the First Class password.' } };
  }
  if (!path) return unavailable;
  // A past claimant gets the same result for any password. The locked
  // check below is still required when two first requests arrive together.
  const previous = { where: { userId, source: firstClassSource }, select: { id: true } } as const;
  if (await db.catalogGrant.findFirst(previous)) return alreadyClaimed;
  const startsAt = new Date();
  let accepted;
  try {
    const resolved = await privateSource(path);
    if (!resolved) return unavailable;
    accepted = acceptsFirstClass(await readFile(resolved, 'utf8'), input.password.trim(), startsAt);
  } catch {
    return unavailable;
  }
  if (accepted === null) return unavailable;
  if (!accepted) return { status: 400, body: { error: 'This password does not qualify.' } };

  // Shared passwords can serve many growers. Only the account is unique.
  // Include expired and revoked grants so retries never reset the clock.
  const expiresAt = anniversary(startsAt);
  return db.$transaction(async (tx) => {
    // Serialize redemptions for this account without blocking other growers.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    if (await tx.catalogGrant.findFirst(previous)) return alreadyClaimed;
    await tx.catalogGrant.create({
      data: {
        userId,
        source: firstClassSource,
        startsAt,
        expiresAt,
        grantedBy: 'first-class-redemption',
        reason: 'One provisional year for an eligible First Class password',
      },
    });
    return { status: 201, body: { expiresAt } };
  });
}
