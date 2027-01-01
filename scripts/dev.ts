import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { parseArgs } from 'node:util';
import { createServer as createViteServer } from 'vite';

const { values } = parseArgs({
  options: { port: { type: 'string' }, strictPort: { type: 'boolean' } },
});
const uiPort = Number(values.port ?? 5173);
if (!Number.isInteger(uiPort) || uiPort < 1 || uiPort > 65535) {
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
  await listen(3001);
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'EADDRINUSE') throw error;
  await listen(0);
}

const address = api.address();
if (!address || typeof address === 'string') throw new Error('API did not bind a TCP port');
const target = `http://127.0.0.1:${address.port}`;
const vite = await createViteServer({
  // Avoid temporary config bundles triggering Node watch restarts.
  configLoader: 'native',
  server: {
    port: uiPort,
    strictPort: values.strictPort,
    proxy: { '/api': target },
  },
});
await vite.listen();

// Auth and CORS read these at module initialization. Cookies on localhost
// span ports, so give each checkout a stable namespace across restarts.
const localUrl = vite.resolvedUrls?.local[0];
if (!localUrl) throw new Error('Vite did not report a local URL');
const origin = new URL(localUrl).origin;
process.env.FRONTEND_URL = origin;
process.env.BETTER_AUTH_URL = origin;
process.env.DEV_COOKIE_PREFIX = 'violetteer-' + createHash('sha256')
  .update(process.cwd()).digest('hex').slice(0, 16);
app = (await import('../server/index.ts')).app;

console.log(`API: ${target}`);
vite.printUrls();
