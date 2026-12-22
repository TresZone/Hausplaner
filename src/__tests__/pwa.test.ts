import { describe, expect, it } from 'vitest';
import { PUBLIC_FILES, serviceWorkerPlugin, serviceWorkerSource } from '../../serviceWorkerPlugin';

describe('service worker', () => {
  it('precaches the given files with relative paths and a versioned cache', () => {
    const source = serviceWorkerSource(['./', 'index.html', 'assets/app.js', ...PUBLIC_FILES], 'v1');
    expect(source).toContain("const CACHE = 'hausplaner-v1'");
    expect(source).toContain('"./index.html"');
    expect(source).toContain('"./assets/app.js"');
    expect(source).toContain('"./manifest.webmanifest"');
    expect(source).not.toContain('"/assets');
  });

  it('keeps the beta out of the parent navigation fallback and isolates the caches', () => {
    const stable = serviceWorkerSource(['./'], 'test');
    const beta = serviceWorkerSource(['./'], 'test', true);
    expect(stable).toContain('request.url.startsWith(BETA)');
    expect(stable).toContain('cacheName: CACHE');
    expect(beta).toContain("const CACHE = 'hausplanerBeta-test'");
    expect(beta).toContain("const TEXTURE_CACHE = 'hausplanerBeta-textures-v1'");
    expect(beta).not.toContain("k.startsWith('hausplaner-')");
    expect(beta).toContain('cacheName: store');
  });

  it('stores the code of the path-traced photo too, so that it works offline and after an update', () => {
    let source = '';
    const plugin = serviceWorkerPlugin(true);
    const generate = plugin.generateBundle as unknown as (options: object, bundle: object) => void;
    generate.call({ emitFile: (file: { source: string }) => (source = file.source) } as never, {}, {
      'assets/index-a.js': {}, 'assets/architecturePhoto-b.js': {}, 'assets/index-a.js.map': {},
    });
    expect(source).toContain('"./assets/architecturePhoto-b.js"');
    expect(source).not.toContain('.map"');
    expect(source).toContain('"./beta.webmanifest"');
  });

  it('lists every icon the manifest needs', () => {
    expect(PUBLIC_FILES).toEqual(expect.arrayContaining(['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']));
  });
});

import indexHtml from '../../index.html?raw';
import manifestSource from '../../public/manifest.webmanifest?raw';
import { STATUS_BAR_COLOR, THEME_COLORS } from '../pwa/themeColor';

describe('installed iPhone app: status bar', () => {
  // iOS 26 colours the status bar from the page (the body background in styles.css). The old
  // "black-translucent" setting is outdated there and "default" gives a white bar, so the tag stays out.
  it('lets iOS take the status bar colour from the page', () => {
    expect(indexHtml).not.toMatch(/<meta name="apple-mobile-web-app-status-bar-style"/);
  });

  it('starts dark everywhere the system may look: theme-color and manifest', () => {
    expect(STATUS_BAR_COLOR).toBe(THEME_COLORS.dark);
    const themeColors = [...indexHtml.matchAll(/<meta name="theme-color" content="([^"]+)"/g)].map((match) => match[1]);
    expect(themeColors).toEqual([STATUS_BAR_COLOR]);
    expect(indexHtml).not.toContain('prefers-color-scheme');
    const manifest = JSON.parse(manifestSource) as { theme_color: string };
    expect(manifest.theme_color).toBe(STATUS_BAR_COLOR);
  });

  it('keeps search engines away', () => {
    expect(indexHtml).toContain('name="robots" content="noindex');
  });
});

import { storageKey } from '../pwa/storage';
it('preserves production keys and separates beta autosaves, backups and preferences', () => {
  for (const key of ['hausplaner.autosave', 'hausplaner.autosave.previous', 'hausplaner.settings']) {
    expect(storageKey(key, false)).toBe(key);
    expect(storageKey(key, true)).toBe('beta.' + key);
  }
});
