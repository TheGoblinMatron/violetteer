import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

// npm ci searches parent directories for a project and removes its dependencies.
// Make sure our node_modules check below examines that same root.
if (
  git('rev-parse', '--show-prefix').trimEnd() ||
  !existsSync('package.json') ||
  !existsSync('package-lock.json')
) {
  throw new Error('Run setup at the root of a linked worktree with a lockfile.');
}
// Git lists the primary checkout first, even when it has switched branches.
const primary = git('worktree', 'list', '--porcelain', '-z').split('\0', 1)[0].slice('worktree '.length);
const source = join(primary, '.env');
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
if (process.cwd() === primary) throw new Error('Run setup in a linked worktree.');
const localEnv = stat('.env');
if (localEnv && !localEnv.isFile()) throw new Error('Expected a regular worktree .env file.');

// Match CI. npm ci removes an existing installation, so only run it in
// a fresh worktree. Finish package setup before bringing in any secrets.
if (!stat('node_modules')) {
  const npm = (...args: string[]) => execFileSync('npm', args, { stdio: 'inherit' });
  npm('ci', '--ignore-scripts', '--no-fund');
  npm('rebuild', '--ignore-scripts=false', '@prisma/engines', 'prisma');
}
if (!existsSync('node_modules/.bin/prisma')) {
  throw new Error('Incomplete node_modules. Check the local installation before retrying.');
}
execFileSync('./node_modules/.bin/prisma', ['generate'], { stdio: 'inherit' });

if (!localEnv) {
  if (stat(source)?.isFile()) {
    git('check-ignore', '-q', '--', '.env');
    writeFileSync('.env', readFileSync(source), { flag: 'wx', mode: 0o600 });
    console.log('Copied .env from the primary checkout.');
  } else {
    console.warn('No regular .env in the primary checkout. Configure DATABASE_URL before starting the API.');
  }
}

// Vite serves these synthetic fixtures in development only. Keep them out of
// public/ so a production build never copies the shared demo library.
const photos = 'demo-photos.local';
const sharedPhotos = join(primary, photos);
if (stat(sharedPhotos)?.isDirectory() && !stat(photos)) {
  git('check-ignore', '-q', '--', photos);
  symlinkSync(sharedPhotos, photos, 'junction');
}
