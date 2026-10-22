import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    emptyOutDir: true,
    lib: {
      entry: resolve(import.meta.dirname, 'src/main.js'),
      name: 'FoldscapeApp',
      formats: ['iife'],
      fileName: () => 'foldscape.js',
    },
    minify: true,
    outDir: 'standalone',
    rollupOptions: {
      output: {
        banner: 'if (window.location.protocol === "file:") {',
        footer: '}',
      },
    },
    sourcemap: false,
  },
});
