import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test(
  'only the current preview revision can publish the Worker',
  { skip: process.platform === 'win32' },
  (t) => {
    const cwd = mkdtempSync(join(tmpdir(), 'worker-publish-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const bin = join(cwd, 'deploy/cloudflare/node_modules/.bin');
    mkdirSync(bin, { recursive: true });
    // Neither GitHub nor Cloudflare should be contacted by this test.
    writeFileSync(
      join(cwd, 'git'),
      `#!/bin/sh
    [ "$*" = "ls-remote --exit-code https://github.com/TheGoblinMatron/violetteer.git refs/heads/preview" ] || exit 2
    [ -n "$TIP" ] || exit 3
    printf '%s\\trefs/heads/preview\\n' "$TIP"
  `,
      { mode: 0o700 },
    );
    writeFileSync(join(bin, 'wrangler'), '#!/bin/sh\necho "invoked $*"\n', { mode: 0o700 });

    function run(branch: string, sha: string, tip = 'current') {
      return spawnSync('/bin/sh', [resolve('deploy/publish-worker.sh')], {
        cwd,
        encoding: 'utf8',
        env: { PATH: cwd, WORKERS_CI_BRANCH: branch, WORKERS_CI_COMMIT_SHA: sha, TIP: tip },
      });
    }
    for (const result of [
      run('main', 'current'),
      run('pr', 'current'),
      run('preview', ''),
      run('preview', 'current', ''),
    ]) {
      assert.notEqual(result.status, 0);
      assert.doesNotMatch(result.stdout, /invoked/);
    }
    const stale = run('preview', 'old');
    assert.equal(stale.status, 0);
    assert.doesNotMatch(stale.stdout, /invoked/);
    const current = run('preview', 'current');
    assert.equal(current.status, 0);
    assert.equal(current.stdout.trim(), 'invoked deploy --message Violetteer preview current');
  },
);
