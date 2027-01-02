import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem } from '../catalog/catalog';
import { availableZones } from '../catalog/design';
import { TABLE_BENCHES, TABLE_ITEMS } from '../catalog/items/tables';
import { objectItem } from '../catalog/objectItem';
import { C } from '../catalog/parts';
import { createPlacedObject } from '../catalog/placement';
import { CATALOG_GROUPS } from '../catalog/shelves';
import type { PlacedObject } from '../model/types';
import { createSampleProject } from '../model/sampleProject';
import { designedModel } from '../viewer3d/designModels';
import { SLAB, steelBar } from '../viewer3d/diningTables';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { finishUrl, slabFinish } from '../viewer3d/interior';
import { TextureCache } from '../viewer3d/textureCache';

const placed = (id: string, more: Partial<PlacedObject> = {}) => ({ ...createPlacedObject(findCatalogItem(id), { x: 0, y: 0 }), ...more });
const model = (id: string, more: Partial<PlacedObject> = {}, fine = true) => { const item = objectItem(placed(id, more)); return designedModel(item, item.parts, true, fine); };
const sizeOf = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); const { min, max } = g.boundingBox!; return { min: min.multiplyScalar(100), max: max.multiplyScalar(100) }; };
const shelvesOf = (id: string) => CATALOG_GROUPS.flatMap((g) => g.shelves.flatMap((shelf) => shelf.sections)).filter((s) => s.items.includes(id)).map((s) => s.title);
const TABLES = TABLE_ITEMS.map((item) => item.id), WOODEN = [...TABLES, 'bench-slab'], ALL = [...WOODEN, 'bench-padded'];

describe('solid wood tables with a live edge', () => {
  it('offers four tables and two benches, found by what people call them', () => {
    expect(TABLES).toHaveLength(4);
    for (const item of TABLE_ITEMS) {
      expect(item.keywords).toEqual(expect.arrayContaining(['Esstisch', 'Massivholz', 'Baumkante']));
      expect(shelvesOf(item.id)).toContain('Massivholztische');
    }
    for (const item of TABLE_BENCHES) {
      expect(item.seats).toHaveLength(3);
      expect(shelvesOf(item.id)).toContain('Bänke & Hocker');
    }
  });

  it.each(ALL)('%s: stands on the floor and keeps to its size, fine and simple', (id) => {
    const { width, depth, height } = findCatalogItem(id);
    for (const fine of [true, false]) {
      let low = 99, high = 0;
      for (const part of model(id, {}, fine)) {
        if (!part.mesh) { low = Math.min(low, part.z); high = Math.max(high, part.z + part.h); continue; }
        const g = part.mesh(), { min, max } = sizeOf(g);
        low = Math.min(low, min.y); high = Math.max(high, max.y);
        for (const name of ['position', 'normal', 'uv']) expect(Array.from(g.getAttribute(name).array).every(Number.isFinite), name).toBe(true);
        expect(Math.max(-min.x, max.x), id).toBeLessThanOrEqual(width / 2 + 0.6);
        expect(Math.max(-min.z, max.z), id).toBeLessThanOrEqual(depth / 2 + 0.6);
        expect(min.y, id).toBeGreaterThan(-0.1);
        expect(max.y, id).toBeLessThanOrEqual(height + 0.6);
      }
      expect(Math.abs(low)).toBeLessThan(0.1);
      expect(Math.abs(high - height)).toBeLessThan(1);
    }
  });

  it.each(WOODEN)('%s: has grown edges, a flat top and a closed board', (id) => {
    const { depth, height } = findCatalogItem(id), faces = model(id).filter((p) => p.slab);
    // Top, two grown edges, two sawn ends, underside
    expect(faces).toHaveLength(6);
    const top = faces[0]!.mesh!(), p = top.getAttribute('position'), reach: number[] = [];
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i) * 100).toBeGreaterThan(height - 0.4);
      expect(p.getY(i) * 100).toBeLessThanOrEqual(height + 1e-3);
      if (i < 73) reach.push(-p.getZ(i) * 100);
    }
    expect(Math.max(...reach) - Math.min(...reach), 'the edge wanders').toBeGreaterThan(depth * 0.02);
    // From every side one hits the board, never its open inside
    const group = new THREE.Group();
    for (const face of faces) group.add(new THREE.Mesh(face.mesh!(), new THREE.MeshBasicMaterial()));
    const z = (height - findCatalogItem(id).parts.find((part) => part.slab)!.h / 2) / 100;
    for (const way of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]] as const) {
      const direction = new THREE.Vector3(...way), from = new THREE.Vector3(0.05, z, 0.02).addScaledVector(direction, -4);
      expect(new THREE.Raycaster(from, direction).intersectObjects(group.children), way.join()).not.toHaveLength(0);
    }
  });

  it('shows each part of the wood sheet where it belongs and never beyond', () => {
    const range = (g: THREE.BufferGeometry) => { const uv = g.getAttribute('uv'), v = Array.from({ length: uv.count }, (_, i) => 1 - uv.getY(i)); return [Math.min(...v), Math.max(...v)] as const; };
    for (const id of WOODEN) {
      const [top, left, right, start, end, below] = model(id).filter((p) => p.slab).map((p) => range(p.mesh!()));
      for (const [found, strip] of [[top, SLAB.top], [below, SLAB.top], [left, SLAB.edge], [right, SLAB.edge], [start, SLAB.end], [end, SLAB.end]] as const) {
        expect(found![0], id).toBeGreaterThanOrEqual(strip[0]);
        expect(found![1], id).toBeLessThanOrEqual(strip[1]);
      }
    }
  });

  it('opens the two boards of the large table like a book', () => {
    const top = model('table-slab-large').find((p) => p.slab)!.mesh!(), uv = top.getAttribute('uv'), columns = 73, rows = uv.count / columns;
    for (let j = 0; j < rows; j++) expect(uv.getY(j * columns)).toBeCloseTo(uv.getY((rows - 1 - j) * columns), 5);
  });

  it('welds frames whose faces look outwards and whose ends stand level', () => {
    const g = steelBar([[0, -30, 0], [0, 30, 70]], { flat: [1, 0, 0], w: 8, t: 6, level: true }), { min, max } = sizeOf(g);
    expect(min.y).toBeCloseTo(0, 3);
    expect(max.y).toBeCloseTo(70, 3);
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    const at = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, i);
    const axis = new THREE.Vector3(0, 0.7, 0.6).normalize(), middle = new THREE.Vector3(0, 0.35, 0);
    for (let i = 0; i < p.count; i += 3) {
      const face = at(p, i + 1).sub(at(p, i)).cross(at(p, i + 2).sub(at(p, i)));
      expect(face.dot(at(n, i))).toBeGreaterThan(0);
      const out = at(p, i).add(at(p, i + 1)).add(at(p, i + 2)).divideScalar(3).sub(middle), side = out.clone().addScaledVector(axis, -out.dot(axis));
      if (Math.abs(at(n, i).y) < 0.999) expect(face.dot(side)).toBeGreaterThan(0);
    }
  });

  it('uses the slab only as long as the top is wood, and keeps its knots for every kind of wood', async () => {
    const urls: string[] = [], cache = new TextureCache(() => {}, async (url) => { urls.push(url); return new THREE.Texture(); });
    cache.photosEnabled = true;
    const library = new FurnitureLibrary(cache);
    library.configure({ mode: 'realistic', textureSize: 256, detailed: true, finishSize: 1024 });
    const loaded = (top?: string) => { urls.length = 0; library.build([placed('table-slab-x', top ? { design: { top: top as never } } : {})], new Set()); return urls.some((url) => url.includes('/slab/')); };
    expect(loaded('marble')).toBe(false);
    expect(loaded('graphite')).toBe(false);
    expect(loaded('walnut')).toBe(true);
    library.dispose(); cache.dispose();
    const files = new Set(Object.keys(import.meta.glob('../../public/textures/v1/interior/slab/*.webp')));
    for (const size of [512, 1024, 2048] as const) for (const kind of ['color', 'normal', 'rough'])
      expect(files.has('../../public/' + finishUrl(slabFinish, size, kind).slice(2)), kind + size).toBe(true);
  });

  it('takes another wood and another steel', () => {
    for (const id of WOODEN) expect(availableZones(findCatalogItem(id)), id).toEqual(expect.arrayContaining(['top', 'trim']));
    expect(availableZones(findCatalogItem('bench-padded'))).toEqual(expect.arrayContaining(['textile', 'trim']));
    expect(findCatalogItem('table-slab-star').parts.find((p) => p.slab)!.color).toBe(C.walnut);
  });

  it('stands in the dining room of the example house, with a chair at every plate', () => {
    const objects = createSampleProject().floors.flatMap((f) => f.objects), table = objects.find((o) => o.catalogId === 'table-slab-x')!;
    const near = objects.filter((o) => o.catalogId.startsWith('chair-cantilever') && Math.hypot(o.position.x - table.position.x, o.position.y - table.position.y) < 160);
    expect(near).toHaveLength(8);
  });
});
