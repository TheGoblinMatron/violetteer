import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import sharp from 'sharp';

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
      const worker = await readFile('src/offline/worker.js', 'utf8');
      const hash = createHash('sha256').update(worker);
      for (const name of files.sort()) hash.update(name).update(await readFile(dir + '/' + name));
      const version = 'violetteer-shell-' + hash.digest('hex').slice(0, 16);
      await writeFile(
        dir + '/sw.js',
        `const SHELL = "${version}", FILES = ${JSON.stringify(files.map((f) => '/' + f))};\n${worker}`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineShell()],
  server: {
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
});
