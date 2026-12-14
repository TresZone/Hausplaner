import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { serviceWorkerSource } from '../../serviceWorkerPlugin';
import { SPECIAL_MATERIALS, SURFACE_MATERIALS, findSurfaceMaterial } from '../catalog/materials';
import { PHOTO_SIZES, PHOTO_TEXTURES, type PhotoFamily, photoFamilyOf, photoSize, photoTint, photoUrl } from '../catalog/photoTextures';
import { QUALITY_PROFILES } from '../viewer3d/renderSettings';
import { type SurfaceLook, TextureCache, type TextureSet } from '../viewer3d/textureCache';

const FAMILIES = Object.keys(PHOTO_TEXTURES) as PhotoFamily[];
/** The texture files in public/ (paths relative to this file). */
const FILES = new Set(Object.keys(import.meta.glob(['../../public/textures/v1/*/*.jpg', '../../public/textures/v1/interior/parquet/*.webp'])));
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

describe('photo textures', () => {
  it('ships every map of every photo in both sizes as files in public/, and nothing else', () => {
    for (const family of FAMILIES) {
      for (const size of PHOTO_SIZES) {
        for (const map of ['color', 'normal', 'rough'] as const) {
          const url = photoUrl(family, map, size);
          expect(url.startsWith('./textures/v1/')).toBe(true); // relative: works in any sub folder
          const file = `../../public/${url.slice(2)}`;
          expect(FILES.has(file), file).toBe(true);
        }
      }
    }
    expect(FILES.size).toBe(FAMILIES.length * PHOTO_SIZES.length * 3);
  });

  it('gives photos only to materials of the catalog, and the ground grass one too', () => {
    const ids = new Set([...SURFACE_MATERIALS, ...Object.values(SPECIAL_MATERIALS)].map((material) => material.id));
    const withPhoto = [...ids].filter((id) => photoFamilyOf(id));
    expect(withPhoto.length).toBeGreaterThanOrEqual(20);
    expect(photoFamilyOf('grass')).toBe('grass');
    expect(photoFamilyOf('garden-asphalt')).toBe('asphalt');
    // Since the package "Texturen" every surface material has a photo: paints, tiles, carpet, marble, metal roof
    expect([...ids].filter((id) => !photoFamilyOf(id))).toEqual([]);
    expect(photoFamilyOf('paint-white')).toBe('paint');
    expect(photoFamilyOf('tiles-white')).toBe('tiles');
    expect(photoFamilyOf('carpet-grey')).toBe('carpet');
    expect(photoFamilyOf('roof-metal')).toBe('metalRoof');
    expect(photoFamilyOf('stone-wall')).toBe('stoneWall');
    // Every family is used by some material, and every photo has its source and size noted
    for (const family of FAMILIES) {
      expect([...ids].some((id) => photoFamilyOf(id) === family), family).toBe(true);
      expect(PHOTO_TEXTURES[family].asset).toMatch(/^[a-z0-9_]+$/);
      expect(PHOTO_TEXTURES[family].size).toBeGreaterThan(0.5);
    }
  });

  it('tints a photo so its average becomes the color of the material', () => {
    for (const id of ['roof-tiles-anthracite', 'brick-light', 'oak-parquet', 'garden-asphalt', 'grass']) {
      const surface = findSurfaceMaterial(id, 'grass');
      const family = photoFamilyOf(id)!;
      const tint = photoTint(family, surface.color);
      const value = Number.parseInt(surface.color.slice(1), 16);
      const target = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((c) => toLinear(c / 255));
      tint.forEach((factor, i) => expect(factor * PHOTO_TEXTURES[family].mean[i]!).toBeCloseTo(target[i]!, 5));
    }
  });

  it('loads the large photos only at the highest level', () => {
    expect(photoSize(256)).toBe(512);
    expect(photoSize(1024)).toBe(1024);
    expect(QUALITY_PROFILES.low.photoSize).toBe(512);
    expect(QUALITY_PROFILES.medium.photoSize).toBe(512);
    expect(QUALITY_PROFILES.high.photoSize).toBe(1024);
  });

  it('keeps the photos in their own cache across app updates', () => {
    const source = serviceWorkerSource(['./'], 'v9');
    expect(source).toContain("const TEXTURE_CACHE = 'hausplaner-textures-v1'");
    expect(source).toContain('k !== TEXTURE_CACHE');
  });
});

describe('texture cache with photos', () => {
  const plaster = findSurfaceMaterial('plaster-grey', 'plaster-grey');
  const paint = findSurfaceMaterial('paint-white', 'paint-white');

  function record() {
    const calls: Array<{ set: TextureSet; look: SurfaceLook }> = [];
    return { calls, apply: (set: TextureSet, look: SurfaceLook) => calls.push({ set, look }) };
  }

  it('shows a plain placeholder first and the tinted photo once its files are loaded', async () => {
    const urls: string[] = [];
    let ready = () => undefined as void;
    const loaded = new Promise<void>((resolve) => (ready = resolve));
    const cache = new TextureCache(() => ready(), async (url) => {
      urls.push(url);
      return new THREE.Texture();
    });
    cache.photosEnabled = true;
    const owner = {};
    const { calls, apply } = record();
    cache.useSurface(plaster, 512, 1024, owner, apply);
    expect(cache.busy).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.look.tint).toBeNull();
    await loaded;
    expect(urls.sort()).toEqual(['./textures/v1/plaster/color-1024.jpg', './textures/v1/plaster/normal-1024.jpg', './textures/v1/plaster/rough-1024.jpg']);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.look.size).toBe(PHOTO_TEXTURES.plaster.size);
    expect(calls[1]!.look.tint).toEqual(photoTint('plaster', plaster.color));
    expect(calls[1]!.set.map.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(calls[1]!.set.map.wrapS).toBe(THREE.RepeatWrapping);
    expect(cache.busy).toBe(false);
    // A second material of the same family gets the loaded photo right away, without loading again
    const second = record();
    cache.useSurface(findSurfaceMaterial('plaster-white', 'plaster-white'), 512, 1024, {}, second.apply);
    expect(second.calls).toHaveLength(1);
    expect(second.calls[0]!.look.tint).not.toBeNull();
    expect(urls).toHaveLength(3);
    cache.dispose();
  });

  it('falls back to the generated textures when a photo cannot be loaded', async () => {
    let ready = () => undefined as void;
    const done = new Promise<void>((resolve) => (ready = resolve));
    const cache = new TextureCache(() => ready(), async () => {
      throw new Error('offline');
    });
    cache.photosEnabled = true;
    const { calls, apply } = record();
    cache.useSurface(plaster, 64, 512, {}, apply);
    await done;
    cache.flush();
    // Placeholder, then the generated textures (placeholder of the generator first, then the finished ones)
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls.every((call) => call.look.tint === null && call.look.size === plaster.repeat)).toBe(true);
    expect((calls[calls.length - 1]!.set.map.image as { width: number }).width).toBe(64);
    cache.dispose();
  });

  it('uses generated textures for materials without a photo and when photos are off', () => {
    const cache = new TextureCache(() => undefined, async () => {
      throw new Error('must not load');
    });
    cache.photosEnabled = true;
    const first = record();
    const custom = { ...paint, id: 'not-in-the-catalog' };
    cache.useSurface(custom, 64, 512, {}, first.apply);
    expect(first.calls[0]!.look).toEqual({ tint: null, roughness: 1, size: custom.repeat, antiTiling: null });
    cache.photosEnabled = false;
    const second = record();
    cache.useSurface(plaster, 64, 512, {}, second.apply);
    expect(second.calls[0]!.look.tint).toBeNull();
    cache.dispose();
  });
});
