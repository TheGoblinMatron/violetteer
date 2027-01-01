import { PrismaPg } from '@prisma/adapter-pg';
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { Socket } from 'node:net';
import { statSync } from 'node:fs';
import { join } from 'node:path';

const loopbacks = new Set(['127.0.0.1', '::1']);

export function localTarget(value: string | undefined, mode: string | undefined) {
  const url = value && URL.parse(value);
  if (
    !url ||
    (mode && mode !== 'development' && mode !== 'test') ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !/^\/[\w-]+$/.test(url.pathname) ||
    url.port === '0' ||
    url.hash
  )
    return null;

  // Rebuild the query so Prisma and pg cannot disagree about a host override.
  const options = new URLSearchParams(url.search);
  url.search = '';
  for (const [key, option] of options) {
    if (url.searchParams.has(key)) return null;
    if (key === 'host') {
      if (!/^\/(?:[\w.-]+\/)*[\w.-]+$/.test(option) || option.split('/').includes('..')) return null;
    } else if (key !== 'schema' || !/^\w+$/.test(option)) return null;
    url.searchParams.set(key, option);
  }
  return url;
}

async function verifyConnection(url: URL) {
  const socket = url.searchParams.get('host');
  // Pin the default too, so pg and the migration engine use the same port.
  if (!url.port) url.port = process.env.PGPORT || '5432';
  if (!url.port || url.port === '0') return false;
  if (socket) {
    const path = join(socket, '.s.PGSQL.' + url.port);
    if (
      !statSync(path, { throwIfNoEntry: false })?.isSocket() ||
      !statSync(path + '.lock', { throwIfNoEntry: false })?.isFile()
    )
      return false;
  }
  if (!socket && url.hostname === 'localhost') {
    const addresses = await lookup('localhost', { all: true });
    if (!addresses.length || addresses.some(({ address }) => !loopbacks.has(address))) return false;
  }

  // A loopback listener might be a tunnel. Check both ends of the connection
  // before handing the same target to Prisma, pinned to the verified IP.
  const adapter = await new PrismaPg({ connectionString: url.href, connectionTimeoutMillis: 5000 }).connect();
  try {
    const client = await adapter.underlyingDriver().connect();
    try {
      const {
        rows: [peer],
      } = await client.query(
        'SELECT inet_client_addr() AS client, inet_client_port() AS port, inet_server_addr() AS server, inet_server_port() AS listener',
      );
      if (socket) return peer.client === null && peer.server === null;
      const { stream } = client.connection;
      if (
        !(stream instanceof Socket) ||
        !stream.remoteAddress ||
        !loopbacks.has(stream.remoteAddress) ||
        peer.server !== stream.remoteAddress ||
        peer.listener !== stream.remotePort ||
        peer.client !== stream.localAddress ||
        peer.port !== stream.localPort
      )
        return false;
      url.hostname = stream.remoteAddress === '::1' ? '[::1]' : stream.remoteAddress;
      return true;
    } finally {
      client.release();
    }
  } finally {
    await adapter.dispose();
  }
}

async function prepare() {
  const { databaseUrl } = await import('../prisma/database-url.ts');
  const target = localTarget(databaseUrl, process.env.NODE_ENV);
  if (!target || !(await verifyConnection(target))) {
    console.error(
      'Refusing automatic migration. Use a direct local PostgreSQL DATABASE_URL in development. See README.md.',
    );
    process.exitCode = 1;
    return;
  }
  // Do not inherit alternate PostgreSQL routing settings.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('PG')));
  execFileSync('./node_modules/.bin/prisma', ['migrate', 'deploy'], {
    env: { ...env, DATABASE_URL: target.href },
    stdio: 'inherit',
  });
}

if (import.meta.main) {
  try {
    await prepare();
  } catch {
    console.error(
      'Local database setup failed. Check PostgreSQL, DATABASE_URL and migration status before retrying npm run dev.',
    );
    process.exitCode = 1;
  }
}
