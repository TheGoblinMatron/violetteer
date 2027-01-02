import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import sharp from 'sharp';
import { checkPackage } from './scripts/check-package.ts';

function offlineShell(): import('vite').Plugin {
  return {
    name: 'offline-shell',
    apply: 'build',
    async writeBundle({ dir = 'dist' }) {
      for (const size of [192, 512]) {
        await sharp('public/violet.svg')
          .resize(size, size)
          .png()
          .toFile(dir + '/violet-' + size + '.png');
      }
      const files = (await readdir(dir, { recursive: true })).filter(
        (name) =>
          /^(assets\/.*|index\.html|manifest\.webmanifest|windowsill\.webp|violet.*\.(svg|png))$/.test(
            name,
          ) && !name.endsWith('.map'),
      );
      const worker = stripTypeScriptTypes(await readFile('src/offline/worker.ts', 'utf8'));
      const digest = (data: string | Buffer) =>
        'sha256-' + createHash('sha256').update(data).digest('base64');
      const integrity: Record<string, string> = {};
      for (const name of files.sort()) {
        const bytes = await readFile(dir + '/' + name);
        integrity['/' + name] = digest(bytes);
      }
      const manifest = JSON.stringify(integrity);
      const version =
        'violetteer-shell-' + createHash('sha256').update(worker).update(manifest).digest('hex').slice(0, 16);
      // Stamp the release ID before hashing the final HTML for installation.
      const path = dir + '/index.html';
      const html = (await readFile(path, 'utf8')).replace('<html ', `<html data-shell="${version}" `);
      await writeFile(path, html);
      integrity['/index.html'] = digest(html);
      await writeFile(
        dir + '/sw.js',
        `const SHELL = "${version}", FILES = ${JSON.stringify(integrity)};\n${worker}`,
      );
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    offlineShell(),
    {
      name: 'protect-first-class-files',
      configResolved(config) {
        // Vite serves public/ without applying server.fs.deny and copies it verbatim.
        if (config.publicDir) checkPackage(config.publicDir);
      },
      configureServer(server) {
        // Also cover a file added to public/ after startup.
        server.middlewares.use((req, res, next) => {
          const path = decodeURIComponent((req.url ?? '').split('?')[0]);
          if (/\/power\.dat/i.test(path)) return res.writeHead(404).end();
          next();
        });
      },
    },
  ],
  server: {
    // Setting deny replaces the Vite defaults, so preserve those too.
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        'power.dat*',
      ],
    },
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
});
