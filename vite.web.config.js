import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Small build for the Cloudflare Worker deployment: Three.js is loaded from a
 * CDN through the import map in index.html, and the built-in PDB files are
 * fetched at start-up from /data/<ID>.pdb (served by worker/index.js).
 * The offline build (`npm run build`) is unchanged.
 */
const THREE_VERSION = '0.185.1';

export default defineConfig({
  base: './',
  resolve: {
    alias: [
      { find: /^\.\/pdb-sources\.js$/, replacement: resolve(import.meta.dirname, 'src/structure/pdb-sources.web.js') },
    ],
  },
  build: {
    outDir: 'dist-web',
    target: 'es2022',
    rollupOptions: { external: [/^three($|\/)/] },
  },
  plugins: [
    {
      name: 'three-import-map',
      transformIndexHtml(html) {
        const base = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}`;
        const map = { imports: { three: `${base}/build/three.module.min.js`, 'three/addons/': `${base}/examples/jsm/` } };
        return html.replace('<head>', `<head>\n    <script type="importmap">${JSON.stringify(map)}</script>`);
      },
    },
  ],
});
