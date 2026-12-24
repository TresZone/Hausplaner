/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import packageInfo from './package.json' with { type: 'json' };
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { serviceWorkerPlugin } from './serviceWorkerPlugin.ts';
import { securityPolicyPlugin } from './securityPolicyPlugin.ts';

// "npm run build"        -> installable web app (PWA) in /dist, e.g. for GitHub Pages
// "npm run build:single" -> one self-contained HTML file in /dist-single (opens via double-click)
// GitHub Actions sets GITHUB_SHA; local builds have none (no Node types here, hence the cast)
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
// "0.2.87": the last number is the number of the publishing run, so every published version has a higher one
const version = env.GITHUB_RUN_NUMBER ? packageInfo.version.replace(/\d+$/, env.GITHUB_RUN_NUMBER) : packageInfo.version;

export default defineConfig(({ mode, command }) => {
  const single = mode === 'single';
  return {
    // Version shown on the welcome screen and in the settings; see src/pwa/version.ts
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __BUILD_TIME__: JSON.stringify(command === 'build' ? new Date().toISOString() : ''),
      __BUILD_COMMIT__: JSON.stringify((env.HAUSPLANER_COMMIT ?? env.GITHUB_SHA ?? '').slice(0, 7)),
    },
    // The security policy (allowed servers, see securityPolicyPlugin.ts) is added to every built page
    plugins: single
      ? [react(), viteSingleFile(), securityPolicyPlugin(true)]
      : [react(), mode === 'beta' && {
          name: 'hausplaner-beta',
          transformIndexHtml(html: string) {
            return html.replace('manifest.webmanifest', 'beta.webmanifest')
              .replace('content="Hausplaner"', 'content="Hausplaner Beta"')
              .replace('<title>Hausplaner</title>', '<title>Hausplaner Beta</title>');
          },
        }, serviceWorkerPlugin(mode === 'beta', version), securityPolicyPlugin(false)],
    // Relative paths, so the app works in any sub folder (GitHub Pages: user.github.io/repo/)
    base: './',
    // Three.js alone is ~600 kB, so the default 500 kB warning is expected
    // GeoTIFF test files (src/__tests__/fixtures) are read as assets
    assetsInclude: ['**/*.tif'],
    build: { outDir: single ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1500 },
    test: { environment: 'node' },
  };
});
