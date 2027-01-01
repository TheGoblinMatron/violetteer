import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('Codex setup installs once and copies only missing private settings', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'violet setup '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const primary = join(root, 'primary');
  const cwd = join(root, 'linked');
  execFileSync('git', ['init', '-q', primary]);
  const git = (...args: string[]) => execFileSync('git', ['-C', primary, ...args]);
  writeFileSync(join(primary, '.gitignore'), '.env\nnode_modules\n*.local\n');
  writeFileSync(join(primary, 'package.json'), '{}');
  writeFileSync(join(primary, 'package-lock.json'), '{}');
  git('add', '.gitignore', 'package.json', 'package-lock.json');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-qm',
    'fixture',
  );
  git('worktree', 'add', '-q', '--detach', cwd);

  // Stand-ins record the install order without contacting npm or PostgreSQL.
  writeFileSync(
    join(root, 'npm'),
    `#!/bin/sh
set -eu
test ! -e .env
echo "$@" >> calls
mkdir -p node_modules/.bin
printf '#!/bin/sh\\necho "$@" >> calls\\n' > node_modules/.bin/prisma
chmod +x node_modules/.bin/prisma
`,
    { mode: 0o755 },
  );
  const setup = (dir = cwd) =>
    execFileSync(process.execPath, [resolve('scripts/setup-worktree.ts')], {
      cwd: dir,
      env: { PATH: root + ':' + process.env.PATH },
      stdio: 'pipe',
    });
  const local = join(cwd, '.env');
  assert.throws(() => setup(primary), /linked worktree/);
  const nested = join(cwd, 'nested');
  mkdirSync(nested);
  for (const file of ['package.json', 'package-lock.json']) writeFileSync(join(nested, file), '{}');
  assert.throws(() => setup(nested), /root of a linked worktree/);
  symlinkSync(join(primary, '.env'), local);
  assert.throws(() => setup(), /regular worktree/);
  unlinkSync(local);
  assert.equal(existsSync(join(cwd, 'calls')), false);
  setup();
  assert.equal(existsSync(local), false);
  const photos = join(primary, 'demo-photos.local');
  assert.equal(existsSync(join(cwd, 'demo-photos.local')), false);
  mkdirSync(photos);
  writeFileSync(join(primary, '.env'), 'EXAMPLE=test\n');
  setup();
  writeFileSync(join(photos, 'sample.webp'), 'fixture');
  assert.equal(readFileSync(join(cwd, 'demo-photos.local', 'sample.webp'), 'utf8'), 'fixture');
  assert.equal(readFileSync(local, 'utf8'), 'EXAMPLE=test\n');
  assert.equal(statSync(local).mode & 0o777, 0o600);
  writeFileSync(local, 'EXAMPLE=local\n');
  setup();
  assert.equal(readFileSync(local, 'utf8'), 'EXAMPLE=local\n');
  assert.equal(readFileSync(join(primary, '.env'), 'utf8'), 'EXAMPLE=test\n');
  unlinkSync(local);
  writeFileSync(join(cwd, '.gitignore'), '!.env\n');
  assert.throws(() => setup(), /check-ignore/);
  assert.equal(existsSync(local), false);
  assert.deepEqual(readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n'), [
    'ci --ignore-scripts --no-fund',
    'rebuild --ignore-scripts=false @prisma/engines prisma',
    'generate',
    'generate',
    'generate',
    'generate',
  ]);
});
