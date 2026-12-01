import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    // Three.js and all ten local PDB files deliberately ship offline in one chunk.
    chunkSizeWarningLimit: 6000,
  },
  plugins: [
    {
      name: 'copy-standalone-build',
      closeBundle() {
        const targetDir = resolve(import.meta.dirname, 'dist/standalone');
        mkdirSync(targetDir, { recursive: true });
        copyFileSync(
          resolve(import.meta.dirname, 'standalone/foldscape.js'),
          resolve(targetDir, 'foldscape.js'),
        );
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    // Same route the deployed Worker serves, so `npm run dev` predicts without CORS.
    proxy: {
      '/api/esmfold': {
        target: 'https://api.esmatlas.com',
        changeOrigin: true,
        rewrite: () => '/foldSequence/v1/pdb/',
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
