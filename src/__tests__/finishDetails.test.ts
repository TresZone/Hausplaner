import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { C, box } from '../catalog/parts';
import { createPlacedObject } from '../catalog/placement';
import { findCatalogItem } from '../catalog/catalog';
import { applyFinishDetail, grazingGlass } from '../viewer3d/finishDetails';
import { finishMap, finishUrl, surfaceFinishes } from '../viewer3d/interior';
import { correctFinishScale, FurnitureLibrary } from '../viewer3d/furniture';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

const files = new Set(Object.keys(import.meta.glob('../../public/textures/v1/interior/*/*.webp')));
const loader = async (_url: string) => new THREE.Texture();
describe('Whole-house material checks', () => {
  it('ships all three maps for every used finish and caps sizes at the asset maximum', () => {
    const profiles = [
      ...Object.values(surfaceFinishes),
      ...Object.values(C).flatMap((color) => [finishMap('wood', color), finishMap('fabric', color), finishMap('leather', color)]),
    ];
    for (const look of profiles)
      if (look)
        for (const quality of [512, 1024, 2048] as const) {
          for (const channel of ['normal', 'rough', 'color']) {
            const file = finishUrl(look, quality, channel);
            expect(files.has('../../public/' + file.slice(2)), file).toBe(true);
            expect(file).toContain('-' + Math.min(quality, look.max) + '.webp');
          }
        }
  });
  it('keeps oak, ash, maple, smoked and natural walnut separate', () => {
    const names = [C.wood, C.oak, C.lightWood, C.darkWood, C.walnut].map((c) => finishMap('wood', c)?.name);
    expect(new Set(names).size).toBe(5);
    expect(names).not.toContain(undefined);
  });
  it('preserves physical plank widths and carpet types and drops the visit assets on exit', async () => {
    const load = vi.fn(loader);
    const cache = new TextureCache(() => {}, load);
    cache.photosEnabled = true;
    const library = new SurfaceMaterials(cache);
    library.configure('realistic', 256, 512, 512);
    const ids = ['oak-light', 'oak-parquet', 'walnut', 'carpet-grey', 'carpet-beige', 'marble'];
    const floors = ids.map((id) => library.get(id, id, 'floor'));
    await vi.waitFor(() => expect(cache.pending).toBe(0));
    expect(new Set(floors.map((f) => f.map)).size).toBe(6);
    expect(load).toHaveBeenCalledTimes(18);
    expect(load.mock.calls.every(([url]) => url.endsWith('512.webp'))).toBe(true);
    const disposed = floors.map((m) => vi.spyOn(m.map!, 'dispose'));
    library.configure('planning', 256);
    cache.trimFinishes();
    for (const call of disposed) expect(call).toHaveBeenCalledOnce();
    cache.dispose();
  });
  it('falls back to regular plank photos after an unavailable finish', async () => {
    const cache = new TextureCache(
      () => {},
      async (url) => {
        if (url.includes('naturalOak')) throw Error('missing');
        return loader(url);
      },
    );
    cache.photosEnabled = true;
    const library = new SurfaceMaterials(cache);
    library.configure('realistic', 256, 512, 512);
    const oak = library.get('oak-parquet', 'oak-parquet', 'floor');
    await vi.waitFor(() => expect(cache.pending).toBe(0));
    expect(oak.map!.repeat.x).toBeCloseTo(1 / 1.7);
    expect(oak.normalScale.x).toBe(1);
    library.dispose();
    cache.dispose();
  });
  it('keeps the glints off appliance grooves, shares neutral maps and separates ceramics from plastic', () => {
    const cache = new TextureCache();
    const make = (k: Parameters<typeof applyFinishDetail>[1], c: string) => {
      const m = new THREE.MeshStandardMaterial({ color: c });
      expect(applyFinishDetail(m, k, c, cache)).toBe(true);
      return m;
    };
    const steel = make('steel', C.fridgeDoor),
      enamel = make('ceramic', C.ceramic),
      plastic = make('plastic', C.grey),
      dark = make('plastic', C.darkGrey);
    cache.flush();
    expect(steel.map).toBeNull();
    expect(steel.normalMap).toBeNull();
    expect(steel.roughnessMap).not.toBeNull();
    expect(enamel.normalMap).not.toBe(plastic.normalMap);
    expect(plastic.map).toBe(dark.map);
    expect(dark.color.getHexString()).not.toBe(plastic.color.getHexString());
    for (const m of [steel, enamel, plastic, dark]) m.dispose();
    cache.dispose();
  });
  it('keeps resized furniture at real texture scale and batches matching scaled items', () => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const uv = g.getAttribute('uv'),
      n = g.getAttribute('normal');
    const before = uv.clone();
    correctFinishScale(g, box(0, 0, 0, 100, 100, 100, C.stone), { x: 2, y: 0.75, z: 1.5 });
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(before.getX(i) * (n.getX(i) ? 0.75 : 2));
      expect(uv.getY(i)).toBeCloseTo(before.getY(i) * (n.getY(i) ? 0.75 : 1.5));
    }
    const lib = new FurnitureLibrary();
    lib.configure({ mode: 'realistic', finishSize: 512, textureSize: 128, detailed: true });
    const tables = [1, 2, 2].map((x, i) => ({
      ...createPlacedObject(findCatalogItem('dining-table'), { x: i * 400, y: 0 }),
      scale: { x, y: 1, z: 1 },
    }));
    const group = lib.build(tables, new Set());
    const counts = new Set(group.children.map((m) => (m as THREE.InstancedMesh).count));
    expect(counts).toEqual(new Set([1, 2]));
    g.dispose();
    lib.dispose();
  });
  it('uses a single transparent pass without a refraction buffer for clear panes', () => {
    const m = grazingGlass(new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.09, depthWrite: false }));
    expect(m.forceSinglePass).toBe(true);
    expect(m.transmission).toBe(0);
    expect(m.customProgramCacheKey()).toBe('visitGlass');
    m.dispose();
  });
});
