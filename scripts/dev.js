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
let app;
const api = createHttpServer((req, res) => {
  if (!app) return res.writeHead(503).end('API starting');
  app(req, res);
});
async function listen(port) {
  api.listen(port, '127.0.0.1');
  await once(api, 'listening');
}
try {
  await listen(3001);
} catch (error) {
  if (error.code !== 'EADDRINUSE') throw error;
  await listen(0);
}

const target = `http://127.0.0.1:${api.address().port}`;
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
const origin = new URL(vite.resolvedUrls.local[0]).origin;
process.env.FRONTEND_URL = origin;
process.env.BETTER_AUTH_URL = origin;
process.env.DEV_COOKIE_PREFIX = 'violetteer-' + createHash('sha256')
  .update(process.cwd()).digest('hex').slice(0, 16);
app = (await import('../server/index.js')).app;

console.log(`API: ${target}`);
vite.printUrls();
