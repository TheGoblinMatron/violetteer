// No HTTP request can select or trigger work. ARM supplies a fresh run ID on startup.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { identityToken } from '../server/lib/identity.ts';

const [run, stage, revision] = process.argv.slice(2);
const account = process.env.AZURE_STORAGE_ACCOUNT;
async function mark(state: 'started' | 'succeeded' | 'failed') {
  const token = await identityToken('https://storage.azure.com/', process.env.MANAGED_IDENTITY_CLIENT_ID);
  const response = await fetch(`https://${account}.blob.core.windows.net/migration-results/${run}/${state}`, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer ' + token,
      'If-None-Match': '*',
      'x-ms-version': '2023-11-03',
      'x-ms-date': new Date().toUTCString(),
      'x-ms-blob-type': 'BlockBlob',
    },
    body: revision,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 412 && state === 'started') return false;
  if (!response.ok) throw new Error('Migration status write failed');
  return true;
}

async function migrate() {
  if (!run) return;
  if (
    !/^[a-f0-9]{32}$/.test(run) ||
    !/^[a-f0-9]{40}$/.test(revision) ||
    revision !== process.env.RELEASE_SHA ||
    stage !== process.env.DEPLOY_ENV ||
    !account ||
    !/^violet[a-z0-9]+$/.test(account)
  )
    throw new Error('Unexpected migration target');
  // Do not repeat a failed or interrupted migration on a platform restart.
  if (!(await mark('started'))) return;
  const status = await new Promise<number | null>((resolve, reject) => {
    const child = spawn('sh', ['deploy/with-db.sh', 'migrate'], { stdio: 'inherit', timeout: 900000 });
    child.once('error', reject);
    child.once('close', resolve);
  });
  await mark(status === 0 ? 'succeeded' : 'failed');
}

// App Service needs an HTTP warmup response even for a private background process.
createServer((_req, res) => res.end('OK')).listen(8080, () => {
  migrate().catch(() =>
    console.error('Migration runner failed. Check the deployment and identity configuration.'),
  );
});
