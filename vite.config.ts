/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { serviceWorkerPlugin } from './serviceWorkerPlugin.ts';

// "npm run build"        -> installable web app (PWA) in /dist, e.g. for GitHub Pages
// "npm run build:single" -> one self-contained HTML file in /dist-single (opens via double-click)
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    plugins: single ? [react(), viteSingleFile()] : [react(), serviceWorkerPlugin()],
    // Relative paths, so the app works in any sub folder (GitHub Pages: user.github.io/repo/)
    base: './',
    // Three.js alone is ~600 kB, so the default 500 kB warning is expected
    build: { outDir: single ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1500 },
    test: { environment: 'node' },
  };
});
