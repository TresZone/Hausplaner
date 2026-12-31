import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem } from '../catalog/catalog';
import { C } from '../catalog/parts';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import { boards, dots, pickets } from '../viewer3d/boards';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { modelParts } from '../viewer3d/modelParts';

const parts = (id: string, fine = true, width?: number) => {
  const placed = createPlacedObject(findCatalogItem(id), { x: 0, y: 0 });
  const item = objectItem(width ? { ...placed, scale: { x: width / findCatalogItem(id).width, y: 1, z: 1 } } : placed);
  return modelParts(item, item.parts, fine);
};
/** In the scene, the object stretches its model. */
const shown = (id: string, width: number, part: ReturnType<typeof parts>[number]) => part.mesh!().scale(width / findCatalogItem(id).width, 1, 1);
const BOARD = { x: 10, y: 5, z: 3, w: 200, d: 14, h: 2.4 };

/** Corners of a triangle in cm, and whether its front really looks along the stored normal. */
function triangles(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  return Array.from({ length: p.count / 3 }, (_, i) => {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i * 3 + k).multiplyScalar(100)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const normal = new THREE.Vector3().fromBufferAttribute(n, i * 3);
    return { a, b, c, normal, front: b.clone().sub(a).cross(c.clone().sub(a)).dot(normal) };
  });
}
const size = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };

describe('boards, laths and screws', () => {
  it.each([['lying boards', boards([BOARD], 0.4)], ['upright boards', boards([{ ...BOARD, w: 9, h: 90 }], 0.4, true)], ['laths', pickets([{ ...BOARD, w: 9, d: 2, h: 80 }], 6)],
    ['screws', dots([[0, 0, 5]], 0.8)], ['screws from the front', dots([[0, 0, 5]], 0.8, true)]] as const)('%s show their outer side everywhere', (_, g) => {
    for (const { front, normal } of triangles(g)) {
      expect(front).toBeGreaterThan(0);
      expect(normal.length()).toBeCloseTo(1, 4);
    }
  });

  it('closes a board all around and keeps its measurements', () => {
    const g = boards([BOARD], 0.4), box = size(g);
    expect((box.max.x - box.min.x) * 100).toBeCloseTo(200, 3);
    expect((box.max.y - box.min.y) * 100).toBeCloseTo(2.4, 3);
    expect(box.min.y * 100).toBeCloseTo(3, 3);
    // Volume of a closed body by its surface: slightly less than the block because of the chamfers
    const volume = triangles(g).reduce((sum, { a, b, c }) => sum + a.dot(b.clone().cross(c)) / 6, 0);
    expect(volume).toBeLessThan(200 * 14 * 2.4);
    expect(volume).toBeGreaterThan(200 * 14 * 2.4 * 0.98);
  });
});

describe('decks and fences', () => {
  const deck = (id: string, width?: number) => parts(id, true, width).find((p) => p.zone === 'top' && p.mesh)!;

  it.each(['balcony', 'balcony-posts', 'roof-terrace'])('%s: the boards lie where one walks, dark gaps below their surface', (id) => {
    const walked = findCatalogItem(id).parts.find((p) => p.tread)!, box = size(deck(id).mesh!());
    expect(box.max.y * 100).toBeCloseTo(walked.z + walked.h, 2);
    const gap = parts(id).find((p) => p.zone === 'fixed' && p.shape === 'box' && p.w > 200 && p.d > 100)!;
    expect(gap.z + gap.h).toBeLessThan(walked.z + walked.h - 0.1);
    expect(gap.z + gap.h).toBeGreaterThan(walked.z + walked.h - 0.5);
  });

  it('covers the whole deck in any size and never puts two joints side by side', () => {
    for (const width of [120, 360, 800]) {
      const g = shown('balcony', width, deck('balcony', width)), box = size(g);
      expect((box.max.x - box.min.x) * 100).toBeGreaterThan(width - 6);
      // Ends of the boards within the deck, per row
      const joints = new Map<number, Set<number>>();
      for (const { a, b, c, normal } of triangles(g)) if (Math.abs(normal.x) > 0.99) {
        const x = Math.round(a.x), row = Math.round((Math.min(a.z, b.z, c.z) + Math.max(a.z, b.z, c.z)) / 2);
        if (Math.abs(x) < width / 2 - 10) joints.set(row, (joints.get(row) ?? new Set()).add(x));
      }
      if (width < 300) expect(joints.size).toBe(0);
      const rows = [...joints].sort(([a], [b]) => a - b);
      for (const [i, [row, ends]] of rows.entries()) for (const x of ends) for (const other of rows[i + 1]?.[1] ?? []) expect(Math.abs(x - other), `${width}: row ${row}`).toBeGreaterThan(20);
    }
  });

  it('leaves the screws out on weak devices', () => {
    expect(parts('roof-terrace', false).length).toBeLessThan(parts('roof-terrace').length);
  });

  it('points the pickets and keeps the height of the fence', () => {
    const lath = parts('fence-picket').find((p) => p.mesh && p.d === 2)!, g = lath.mesh!();
    expect(size(g).max.y * 100).toBeCloseTo(90, 1);
    const top = triangles(g).flatMap(({ a, b, c }) => [a, b, c]).filter((p) => p.y > 89.9);
    expect(new Set(top.map((p) => p.x.toFixed(1))).size).toBe(findCatalogItem('fence-picket').parts.filter((p) => p.d === 2).length);
  });

  it('fits long fences and walls with more fields and stones', () => {
    const stones = (width: number) => parts('garden-wall', true, width).filter((p) => p.zone === 'top').length;
    expect(stones(600)).toBeGreaterThan(stones(300));
    const g = shown('fence-boards', 540, parts('fence-boards', true, 540).find((p) => p.mesh)!), box = size(g);
    expect((box.max.x - box.min.x) * 100).toBeGreaterThan(520);
  });
});

describe('models of any length', () => {
  it.each([['fence-boards', 540], ['garden-wall', 700], ['canopy-flat', 420], ['balcony', 700], ['downlight-row', 500]] as const)('%s keeps the size of its small parts at %s cm', (id, width) => {
    const stretch = width / findCatalogItem(id).width;
    const smallest = (list: ReturnType<typeof parts>, factor: number) => Math.min(...list.filter((p) => !p.mesh).map((p) => p.w * factor));
    const share = smallest(parts(id, true, width), stretch) / smallest(parts(id), 1);
    // Stones and panels divide the length evenly, so they differ a little
    expect(share).toBeGreaterThan(0.9);
    expect(share).toBeLessThan(1.1);
    const box = new THREE.Box3();
    for (const p of parts(id, true, width)) box.expandByPoint(new THREE.Vector3((Math.abs(p.x) + p.w / 2) * stretch, 0, 0));
    expect(box.max.x).toBeLessThan(width / 2 + 4);
  });

  it('keeps the rain spout of a wide and high canopy round', () => {
    const item = findCatalogItem('canopy-flat'), scale = { x: 2, y: 1.5, z: 1.5 };
    const placed = objectItem({ ...createPlacedObject(item, { x: 0, y: 0 }), scale });
    const spout = modelParts(placed, placed.parts, true).find((p) => p.pitch === 90 && p.color === C.metal)!;
    expect(spout.w * scale.x).toBeCloseTo(3, 5);
    expect(spout.d * scale.z).toBeCloseTo(3, 5);
    expect(spout.h * scale.y).toBeCloseTo(4.4, 5);
  });
});

describe('fixtures', () => {
  it.each(['mirror', 'mirror-cabinet'])('%s keeps the glass that reflects the room', (id) => {
    const glass = findCatalogItem(id).parts.filter((p) => p.color === C.mirror);
    expect(glass.length).toBeGreaterThan(0);
    expect(parts(id).filter((p) => p.color === C.mirror)).toEqual(glass);
  });

  it.each(['outdoor-light', 'path-light', 'downlight', 'downlight-row', 'spot-rail', 'canopy-flat', 'mirror-cabinet'])('%s still has lit parts', (id) => {
    expect(parts(id).filter((p) => p.glow).length).toBeGreaterThanOrEqual(findCatalogItem(id).parts.filter((p) => p.glow).length);
  });

  it.each(['bathtub', 'bathtub-corner'])('%s is a hollow with a rim: its floor lies deep below the edge', (id) => {
    const g = parts(id).find((p) => p.hollow)!.mesh!();
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    const down = (x: number, y: number) => new THREE.Raycaster(new THREE.Vector3(x / 100, 2, y / 100), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0]!.point.y * 100;
    expect(down(0, 0)).toBeLessThan(20);
    expect(down(-findCatalogItem(id).width / 2 + 4, 0)).toBeCloseTo(58, 0);
  });

  it('draws the arrows of the shutter keys as single triangles', () => {
    const arrows = parts('shutter-switch').filter((p) => p.mesh);
    expect(arrows).toHaveLength(2);
    const width = (g: THREE.BufferGeometry, up: boolean) => {
      const box = size(g), y = up ? box.max.y : box.min.y, p = g.getAttribute('position');
      const xs = Array.from({ length: p.count }, (_, i) => i).filter((i) => Math.abs(p.getY(i) - y) < 1e-5).map((i) => p.getX(i));
      return Math.max(...xs) - Math.min(...xs);
    };
    const [up, down] = arrows.map((p) => p.mesh!()).sort((a, b) => size(b).max.y - size(a).max.y) as [THREE.BufferGeometry, THREE.BufferGeometry];
    expect(width(up, true)).toBeCloseTo(0, 5);
    expect(width(down, false)).toBeCloseTo(0, 5);
  });

  it('keeps the cabinet and the design areas of the TV board', () => {
    const before = findCatalogItem('tv-board').parts, after = parts('tv-board');
    expect(after.filter((p) => p.color === C.screen)).toHaveLength(1);
    expect(after.some((p) => p.color === C.walnut)).toBe(before.some((p) => p.color === C.walnut));
  });

  it('builds every model into the scene without missing texture coordinates', () => {
    const library = new FurnitureLibrary();
    library.configure({ mode: 'realistic', finishSize: 512, textureSize: 256, detailed: true });
    const placed = ['balcony', 'fence-picket', 'monitor', 'bathtub', 'shutter-switch'].map((id) => ({ ...createPlacedObject(findCatalogItem(id), { x: 0, y: 0 }), elevation: 0 }));
    library.build(placed, new Set()).traverse((mesh) => {
      if (mesh instanceof THREE.Mesh) for (const name of ['position', 'normal', 'uv']) expect((mesh as THREE.Mesh).geometry.getAttribute(name)).toBeDefined();
    });
    library.dispose();
  });
});
