import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Detect consecutive fixed-width First Class records even if a copy was
// renamed or embedded in a text asset. Never include matched bytes in errors.
const records = /(?:\d{2}(?:0[1-9]|1[0-2])(?=[a-zA-Z])[a-zA-Z ]{12}){3}/;

function containsRecords(path: string) {
  const contents = readFileSync(path, 'latin1');
  if (records.test(contents)) return true;
  // Small imported assets can become inline data URLs in JavaScript or CSS.
  for (const match of contents.matchAll(/;base64,([A-Za-z0-9+/]{64,})/g)) {
    if (records.test(Buffer.from(match[1], 'base64').toString('latin1'))) return true;
  }
  return false;
}

export function checkPackage(path: string) {
  const info = lstatSync(path);
  if (info.isSymbolicLink()) throw new Error('Unexpected symbolic link in package: ' + path);
  if (info.isDirectory()) {
    for (const entry of readdirSync(path)) checkPackage(join(path, entry));
    return;
  }
  if (/^power\.dat/i.test(basename(path)) || containsRecords(path)) {
    throw new Error('Possible First Class credentials in package: ' + path);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const path of process.argv.slice(2)) checkPackage(path);
}
