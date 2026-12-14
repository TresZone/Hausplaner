import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem } from '../catalog/catalog';
import { C } from '../catalog/parts';
import { generateTexturePixels } from '../catalog/texturePixels';
import { finishMap } from '../viewer3d/interior';
import { beddingCover, tailoredParts, textileGeometry, pillow } from '../viewer3d/textiles';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

describe('Visit material library', () => {
  it('distinguishes upholstery, bath linen, cotton, rugs and wood finishes', () => {
    const names = [C.fabricSand, C.towelBlue, C.pillow, C.linen, C.rug, C.velvet].map((c) => finishMap('fabric', c)!.name);
    expect(new Set(names).size).toBe(6);
    expect(finishMap('wood', C.lightWood)!.name).toBe('maple');
    expect(finishMap('wood', C.darkWood)!.name).toBe('smoked');
  });
  it('keeps straight boards and herringbone distinct in split view and during a visit', async () => {
    const load = vi.fn(async (_url: string) => new THREE.Texture());
    const cache = new TextureCache(() => {}, load);
    cache.photosEnabled = true;
    const library = new SurfaceMaterials(cache);
    const floor = (id?: string) => library.get(id, 'oak-parquet', 'floor');
    library.configure('planning', 256);
    expect(floor('oak-herringbone').map).toBeNull();
    expect(load).not.toHaveBeenCalled();
    for (const visitSize of [undefined, 512] as const) {
      library.configure('realistic', 256, 512, visitSize);
      const boards = floor();
      expect(floor('oak-parquet')).toBe(boards);
      const zigzag = floor('oak-herringbone');
      await vi.waitFor(() => expect(cache.pending).toBe(0));
      expect(zigzag.map).not.toBe(boards.map);
      expect(zigzag.map!.repeat.x).toBeCloseTo(1 / 3.4);
      expect(boards.map!.repeat.x).toBeCloseTo(1 / (visitSize ? 2.4 : 1.7));
    }
    expect(load).toHaveBeenCalledTimes(9);
    expect(load.mock.calls.filter(([url]) => url.includes('/naturalOak/'))).toHaveLength(3);
    expect(load.mock.calls.filter(([url]) => url.includes('/parquet/'))).toHaveLength(3);
    expect(load.mock.calls.filter(([url]) => url.includes('/woodFloor/'))).toHaveLength(3);
    library.dispose();
    cache.dispose();
  });
  it('preserves tile sizes in metres and provides matte recessed joints', () => {
    const cache = new TextureCache();
    const library = new SurfaceMaterials(cache);
    library.configure('realistic', 256, 512, 512);
    const wall = library.get('tiles-white', 'paint-white', 'wall');
    const floor = library.get('tiles-sand', 'oak-light', 'floor');
    cache.flush();
    expect(wall.map!.repeat.x).toBeCloseTo(1 / 0.6);
    expect(floor.map!.repeat.x).toBeCloseTo(1 / 1.2);
    const pixels = generateTexturePixels({ pattern: 'porcelain', color: '#ffffff', accent: '#555555', roughness: 0.2 }, 128);
    const g = (i: number) => pixels.roughness[(i + 128 * 32) * 4 + 1]!;
    expect(g(64)).toBeGreaterThan(g(32) + 100);
    library.dispose();
    cache.dispose();
  });
  it.each(['double-bed', 'boxspring-bed', 'single-bed', 'bunk-bed'])('tailors %s without changing the editable object', (id) => {
    const item = findCatalogItem(id);
    const old = structuredClone(item.parts);
    const parts = tailoredParts(item, item.parts, true);
    const cover = beddingCover(item, parts)!;
    const full = textileGeometry(cover, cover, true)!;
    const low = textileGeometry(cover, cover, false)!;
    for (const g of [full, low]) {
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y - g.boundingBox!.min.y).toBeGreaterThan(cover.h / 100);
      expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeLessThanOrEqual(item.width / 100 + 0.001);
      expect(Array.from(g.getAttribute('normal').array).every(Number.isFinite)).toBe(true);
    }
    expect(full.index!.count).toBeGreaterThan(low.index!.count);
    expect(item.parts).toEqual(old);
    full.dispose();
    low.dispose();
  });
  it('reduces the pillow mesh in the lightweight view', () => {
    const low = pillow(0.45, 0.37, 0.14, true, 0, false);
    const full = pillow(0.45, 0.37, 0.14, true, 0, true);
    expect(low.index!.count).toBeLessThan(full.index!.count / 2);
    low.dispose();
    full.dispose();
  });
});
