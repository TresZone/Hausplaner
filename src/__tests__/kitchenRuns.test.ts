import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem, matchesSearch, UNKNOWN_ITEM } from '../catalog/catalog';
import { cornerBaseUnit, cornerWallUnit } from '../catalog/items/kitchen';
import { JOIN_GAP, kitchenJoins } from '../catalog/kitchenRuns';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import type { PlacedObject } from '../model/types';
import { FurnitureLibrary, JOINED_OBJECT_IDS } from '../viewer3d/furniture';
import { unionOfRects } from '../utils/rectUnion';

const place = (catalogId: string, x: number, y: number, rotation = 0, extra: Partial<PlacedObject> = {}): PlacedObject => ({
  ...createPlacedObject(findCatalogItem(catalogId), { x, y }, rotation),
  ...extra,
});

/** Area of an outline with holes (cm²). */
const areaOf = (outer: readonly { x: number; y: number }[], holes: readonly (readonly { x: number; y: number }[])[] = []) => {
  const signed = (loop: readonly { x: number; y: number }[]) =>
    loop.reduce((sum, a, i) => {
      const b = loop[(i + 1) % loop.length]!;
      return sum + a.x * b.y - b.x * a.y;
    }, 0) / 2;
  return Math.abs(signed(outer)) - holes.reduce((sum, hole) => sum + Math.abs(signed(hole)), 0);
};

const worktops = (objects: readonly PlacedObject[]) => kitchenJoins(objects).surfaces.filter((s) => s.role === 'worktop');

describe('union of rectangles (outline of joined worktops)', () => {
  it('joins rectangles side by side into one outline without inner edges', () => {
    const [area, ...rest] = unionOfRects([{ x0: 0, y0: 0, x1: 60, y1: 60 }, { x0: 60, y0: 0, x1: 120, y1: 60 }]);
    expect(rest).toHaveLength(0);
    expect(area!.outer).toHaveLength(4);
    expect(areaOf(area!.outer)).toBeCloseTo(120 * 60);
  });

  it('makes an L-shape around a corner and keeps a cut-out as a hole', () => {
    const [corner] = unionOfRects([{ x0: 0, y0: 0, x1: 120, y1: 60 }, { x0: 0, y0: 60, x1: 60, y1: 120 }]);
    expect(corner!.outer).toHaveLength(6);
    const ring = unionOfRects([
      { x0: 0, y0: 0, x1: 80, y1: 8 },
      { x0: 0, y0: 52, x1: 80, y1: 60 },
      { x0: 0, y0: 8, x1: 15, y1: 52 },
      { x0: 65, y0: 8, x1: 80, y1: 52 },
    ]);
    expect(ring).toHaveLength(1);
    expect(ring[0]!.outer).toHaveLength(4);
    expect(ring[0]!.holes).toHaveLength(1);
    expect(areaOf(ring[0]!.outer, ring[0]!.holes)).toBeCloseTo(80 * 60 - 50 * 44);
  });

  it('closes small gaps but keeps units further apart separate', () => {
    expect(unionOfRects([{ x0: 0, y0: 0, x1: 60, y1: 60 }, { x0: 61.5, y0: 0, x1: 120, y1: 60 }], JOIN_GAP)).toHaveLength(1);
    expect(unionOfRects([{ x0: 0, y0: 0, x1: 60, y1: 60 }, { x0: 70, y0: 0, x1: 130, y1: 60 }], JOIN_GAP)).toHaveLength(2);
  });
});

describe('kitchen "aus einem Guss": continuous worktop and plinth', () => {
  it('gives base units side by side one worktop and one plinth and leaves out their own', () => {
    const objects = [place('kitchen-base', 0, 0), place('dishwasher', 60, 0), place('kitchen-sink', 130, 0), place('stove', 200, 0)];
    const joins = kitchenJoins(objects);
    const [worktop, ...more] = worktops(objects);
    expect(more).toHaveLength(0);
    expect(worktop!.objectIds).toHaveLength(4);
    expect(worktop!.areas).toHaveLength(1);
    // 260 cm long, 60 deep, with the sink's cut-out as a hole
    expect(worktop!.areas[0]!.outer).toHaveLength(4);
    expect(worktop!.areas[0]!.holes).toHaveLength(1);
    expect(worktop!.bottom).toBeCloseTo(86);
    expect(worktop!.top).toBeCloseTo(90);
    const plinths = joins.surfaces.filter((s) => s.role === 'plinth');
    expect(plinths).toHaveLength(1);
    expect(plinths[0]!.areas).toHaveLength(1);
    for (const object of objects) {
      const parts = joins.items.get(object.id)!.parts;
      expect(parts.some((part) => part.role)).toBe(false);
      // Everything else stays, e.g. the hob on the stove and the sink's basin
      expect(parts.length).toBe(objectItem(object).parts.filter((part) => !part.role).length);
    }
  });

  it('keeps units apart when there is a real gap between them', () => {
    const objects = [place('kitchen-base', 0, 0), place('kitchen-drawers', 70, 0)];
    expect(kitchenJoins(objects).surfaces).toHaveLength(0);
    expect(kitchenJoins(objects).items.size).toBe(0);
  });

  it('closes a small gap of a centimeter or two', () => {
    const objects = [place('kitchen-base', 0, 0), place('kitchen-drawers', 61.5, 0)];
    const [worktop] = worktops(objects);
    expect(worktop!.areas).toHaveLength(1);
    expect(areaOf(worktop!.areas[0]!.outer)).toBeCloseTo(121.5 * 60, 0);
  });

  it('runs the worktop around the corner unit into the units along both walls', () => {
    // Corner unit in the back-left corner, a unit along the back wall and one along the left wall (front to the right)
    const objects = [place('kitchen-corner-carousel', 0, 0), place('kitchen-base', 75, -15), place('kitchen-drawers', -15, 75, 270)];
    const [worktop, ...more] = worktops(objects);
    expect(more).toHaveLength(0);
    expect(worktop!.objectIds).toHaveLength(3);
    expect(worktop!.areas[0]!.outer).toHaveLength(6);
    expect(areaOf(worktop!.areas[0]!.outer)).toBeCloseTo(150 * 60 + 90 * 60, 0);
  });

  it('joins a peninsula that stands directly against the run, but not one that stands apart', () => {
    const run = [place('kitchen-base', 0, 0), place('kitchen-drawers', 60, 0), place('kitchen-base', 120, 0)];
    // Island turned by 90°: its 180 cm run away from the worktop's front edge (y = 30)
    const direct = place('kitchen-island-flush', 60, 30 + 90, 90);
    const joined = kitchenJoins([...run, direct]);
    const [worktop] = joined.surfaces.filter((s) => s.role === 'worktop');
    expect(worktop!.objectIds).toContain(direct.id);
    expect(worktop!.areas).toHaveLength(1);
    // T-shape: 180 × 60 run plus 90 × 180 peninsula
    expect(areaOf(worktop!.areas[0]!.outer)).toBeCloseTo(180 * 60 + 90 * 180, 0);
    // The island (92 cm) takes the run's height (90 cm): its body ends exactly under the joined worktop
    expect(worktop!.top).toBeCloseTo(90);
    const island = joined.items.get(direct.id)!;
    const body = Math.max(...island.parts.map((part) => part.z + part.h));
    expect(body).toBeCloseTo(86);

    const apart = place('kitchen-island-flush', 60, 30 + 90 + 20, 90);
    const separate = kitchenJoins([...run, apart]);
    expect(separate.surfaces.find((s) => s.role === 'worktop')!.objectIds).not.toContain(apart.id);
    expect(separate.items.has(apart.id)).toBe(false);
  });

  it('does not join units at an angle or at a very different height', () => {
    expect(worktops([place('kitchen-base', 0, 0), place('kitchen-base', 60, 0, 45)])).toHaveLength(0);
    expect(worktops([place('kitchen-base', 0, 0), place('kitchen-base', 60, 0, 0, { scale: { x: 1, y: 1, z: 110 / 90 } })])).toHaveLength(0);
  });

  it('works with mirrored and resized units', () => {
    // Mirrored corner unit for the right-hand corner, a wider unit to its left
    const corner = place('kitchen-corner-carousel', 0, 0, 0, { mirrored: true });
    const wide = place('kitchen-base', -90, -15, 0, { scale: { x: 1.5, y: 1, z: 1 } });
    const [worktop] = worktops([corner, wide]);
    expect(worktop!.objectIds).toHaveLength(2);
    expect(areaOf(worktop!.areas[0]!.outer)).toBeCloseTo(180 * 60 + 30 * 60, 0);
  });

  it('only joins kitchen units', () => {
    // Two wardrobes with plinths side by side keep their own plinths
    expect(kitchenJoins([place('wardrobe', 0, 0), place('wardrobe', 100, 0)]).surfaces).toHaveLength(0);
  });
});

describe('corner units', () => {
  it('has a large and a carousel corner base unit and a corner wall cabinet', () => {
    for (const id of ['kitchen-corner', 'kitchen-corner-carousel', 'wall-cabinet-corner']) expect(findCatalogItem(id)).not.toBe(UNKNOWN_ITEM);
    // Existing plans keep the size of their corner unit
    expect(findCatalogItem('kitchen-corner').width).toBe(110);
    expect(findCatalogItem('kitchen-corner-carousel').width).toBe(90);
    expect(findCatalogItem('wall-cabinet-corner').elevation).toBe(145);
    expect(CATALOG_SEARCH('Eckschrank')).toEqual(expect.arrayContaining(['kitchen-corner', 'kitchen-corner-carousel', 'wall-cabinet-corner']));
  });

  it('builds the L-shape inside its size, with the fronts at the inner corner', () => {
    for (const [build, size, leg] of [
      [cornerBaseUnit, { width: 90, depth: 90, height: 90 }, 60],
      [cornerBaseUnit, { width: 120, depth: 100, height: 90 }, 60],
      [cornerWallUnit, { width: 65, depth: 65, height: 70 }, 35],
    ] as const) {
      const parts = build(size);
      for (const part of parts) {
        expect(part.x - part.w / 2).toBeGreaterThanOrEqual(-size.width / 2 - 1e-6);
        expect(part.x + part.w / 2).toBeLessThanOrEqual(size.width / 2 + 1e-6);
        expect(part.y - part.d / 2).toBeGreaterThanOrEqual(-size.depth / 2 - 1e-6);
        expect(part.y + part.d / 2).toBeLessThanOrEqual(size.depth / 2 + 1e-6);
        expect(part.z + part.h).toBeLessThanOrEqual(size.height + 1e-6);
      }
      // Nothing in the free square in front of the inner corner
      const free = { x: -size.width / 2 + leg + 5, y: -size.depth / 2 + leg + 5 };
      expect(parts.some((part) => Math.abs(part.x - free.x) < part.w / 2 && Math.abs(part.y - free.y) < part.d / 2)).toBe(false);
    }
  });
});

const CATALOG_SEARCH = (query: string) => ['kitchen-corner', 'kitchen-corner-carousel', 'wall-cabinet-corner'].filter((id) => matchesSearch(findCatalogItem(id), query));

describe('joined worktop in 3D', () => {
  it('draws one worktop mesh over the units at worktop height, in both looks', () => {
    const objects = [place('kitchen-base', 0, 0), place('kitchen-sink', 70, 0)];
    for (const mode of ['planning', 'realistic'] as const) {
      const library = new FurnitureLibrary();
      library.configure({ mode, textureSize: 64, detailed: mode === 'realistic' });
      const group = library.build(objects, new Set());
      const worktop = group.getObjectByName('kitchen-worktop') as THREE.Mesh;
      expect(worktop).toBeDefined();
      expect(worktop.userData[JOINED_OBJECT_IDS]).toEqual(objects.map((o) => o.id));
      const box = new THREE.Box3().setFromObject(worktop);
      expect(box.min.y).toBeCloseTo(0.86, 3);
      expect(box.max.y).toBeCloseTo(0.9, 3);
      expect(box.min.x).toBeCloseTo(-0.3, 3);
      expect(box.max.x).toBeCloseTo(1.1, 3);
      expect(box.min.z).toBeCloseTo(-0.3, 3);
      expect(box.max.z).toBeCloseTo(0.3, 3);
      expect(group.getObjectByName('kitchen-plinth')).toBeDefined();
      library.dispose();
    }
  });
});
