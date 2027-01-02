import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptsFirstClass, anniversary } from '../server/lib/legacyGrants.ts';

const now = new Date('2027-01-01T00:00:00.000Z');
const record = (date: string, word: string) => date + word.padEnd(12);

test('expiration months include both 24-month endpoints, independent of order and gaps', () => {
  const file =
    [
      record('2412', 'older'),
      record('2501', 'edge'),
      record('2701', 'present'),
      record('2902', 'later'),
      record('2901', 'future'),
      record('2501', 'duplicate'),
    ].join('') + '\r\n';
  for (const code of ['edge', 'PRESENT', 'future', 'duplicate']) {
    assert.equal(acceptsFirstClass(file, code, now), true);
  }
  for (const code of ['older', 'later', '', 'unknown', 'edgecase', '0123']) {
    assert.equal(acceptsFirstClass(file, code, now), false);
  }
  assert.equal(acceptsFirstClass(file, 'edge', new Date('2027-02-01Z')), false);
  assert.equal(acceptsFirstClass(file, 'later', new Date('2027-02-01Z')), true);
});

test('malformed sources fail closed even after an eligible match', () => {
  const ok = record('2701', 'sample');
  for (const file of ['', ok.slice(1), ok + record('2713', 'bad'), ok + record('2701', 'bad!')]) {
    assert.equal(acceptsFirstClass(file, 'sample', now), null);
  }
});

test('a provisional year starts at redemption and uses the UTC calendar anniversary', () => {
  assert.deepEqual(anniversary(now), new Date('2028-01-01Z'));
  assert.deepEqual(anniversary(new Date('2027-11-30T08:30:12.345Z')), new Date('2028-11-30T08:30:12.345Z'));
  assert.deepEqual(anniversary(new Date('2028-02-29T12:00:00Z')), new Date('2029-02-28T12:00:00Z'));
});

test('the full rolling window moves at UTC midnight across year and leap-month boundaries', () => {
  for (let m = 0; m < 48; m++) {
    const current = new Date(Date.UTC(2026, m, 1));
    const previous = new Date(current.getTime() - 1);
    for (let offset = -26; offset <= 26; offset++) {
      const code = new Date(Date.UTC(2026, m + offset, 1)).toISOString().slice(2, 7).replace('-', '');
      const file = record(code, 'abcdefghijkl');
      assert.equal(acceptsFirstClass(file, 'ABCDEFGHIJKL', current), Math.abs(offset) <= 24);
      assert.equal(acceptsFirstClass(file, 'abcdefghijkl', previous), Math.abs(offset + 1) <= 24);
    }
  }
});
