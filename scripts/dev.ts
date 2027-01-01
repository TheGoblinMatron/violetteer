import { createHash, randomInt } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { parseArgs } from 'node:util';
import { createServer as createViteServer } from 'vite';

const { values } = parseArgs({
  options: { port: { type: 'string' }, strictPort: { type: 'boolean' } },
});
const portFile = '.dev-port.local';
const linked = statSync('.git', { throwIfNoEntry: false })?.isFile();
const validPort = (port: number) => Number.isInteger(port) && port >= 1 && port <= 65535;
const savedPort =
  values.port === undefined && statSync(portFile, { throwIfNoEntry: false })?.isFile()
    ? Number(readFileSync(portFile, 'utf8'))
    : NaN;
// Stay below the usual ephemeral range so outgoing connections are unlikely
// to take the remembered port while the worktree is stopped.
const randomPort = () => randomInt(12000, 30000);
const uiPort =
  values.port !== undefined
    ? Number(values.port)
    : validPort(savedPort)
      ? savedPort
      : linked
        ? randomPort()
        : 5173;
if (!validPort(uiPort)) {
  throw new Error('--port must be an integer from 1 to 65535.');
}

// Keep the socket bound while Vite starts so concurrent worktrees can't race
// between checking a free port and opening it.
let app: typeof import('../server/index.ts').app | null = null;
const api = createHttpServer((req, res) => {
  if (!app) return res.writeHead(503).end('API starting');
  app(req, res);
});
async function listen(port: number) {
  api.listen(port, '127.0.0.1');
  await once(api, 'listening');
}
try {
  await listen(linked ? 0 : 3001);
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'EADDRINUSE') throw error;
  await listen(0);
}

const address = api.address();
if (!address || typeof address === 'string') throw new Error('API did not bind a TCP port');
const target = `http://127.0.0.1:${address.port}`;
const vite = await createViteServer({
  configLoader: 'native',
  server: {
    port: uiPort,
    strictPort: true,
    proxy: { '/api': target },
  },
});
for (let attempt = 0; ; attempt++) {
  try {
    await vite.listen(attempt === 0 ? uiPort : randomPort());
    break;
  } catch (error) {
    // Vite converts EADDRINUSE into a plain Error in strict mode.
    if (
      values.strictPort ||
      attempt >= 8 ||
      !(error instanceof Error) ||
      !/^Port \d+ is already in use$/.test(error.message)
    )
      throw error;
    console.warn(`${error.message}. Trying a random port.`);
  }
}

// Auth and CORS read these at module initialization. Cookies on localhost
// span ports, so give each checkout a stable namespace across restarts.
const localUrl = vite.resolvedUrls?.local[0];
if (!localUrl) throw new Error('Vite did not report a local URL');
const { origin, port } = new URL(localUrl);
if (values.port === undefined && Number(port) !== savedPort) {
  // Only remember a successful bind. Explicit --port overrides are one-off.
  const temporary = `${portFile}.${process.pid}.local`;
  writeFileSync(temporary, port + '\n', { flag: 'wx' });
  renameSync(temporary, portFile);
}
process.env.FRONTEND_URL = origin;
process.env.BETTER_AUTH_URL = origin;
process.env.DEV_COOKIE_PREFIX =
  'violetteer-' + createHash('sha256').update(process.cwd()).digest('hex').slice(0, 16);
app = (await import('../server/index.ts')).app;

console.log(`API: ${target}`);
vite.printUrls();
