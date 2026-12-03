import { describe, expect, it } from 'vitest';
import { PUBLIC_FILES, serviceWorkerSource } from '../../serviceWorkerPlugin';

describe('service worker', () => {
  it('precaches the given files with relative paths and a versioned cache', () => {
    const source = serviceWorkerSource(['./', 'index.html', 'assets/app.js', ...PUBLIC_FILES], 'v1');
    expect(source).toContain("const CACHE = 'hausplaner-v1'");
    expect(source).toContain('"./index.html"');
    expect(source).toContain('"./assets/app.js"');
    expect(source).toContain('"./manifest.webmanifest"');
    expect(source).not.toContain('"/assets');
  });

  it('lists every icon the manifest needs', () => {
    expect(PUBLIC_FILES).toEqual(expect.arrayContaining(['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']));
  });
});
