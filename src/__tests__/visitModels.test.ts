import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { mirroredItem } from '../catalog/objectItem';
import { joinedVariant } from '../catalog/kitchenRuns';
import { createPlacedObject } from '../catalog/placement';
import { C } from '../catalog/parts';
import { visitParts } from '../viewer3d/appliances';
import { modelParts } from '../viewer3d/modelParts';
import { tailoredParts } from '../viewer3d/textiles';
import { FurnitureLibrary, OBJECT_IDS } from '../viewer3d/furniture';
import { serializeProject, parseProject } from '../io/projectJson';
import { createEmptyProject } from '../model/factory';

function rendered(id: string, fine: boolean) {
  const item = findCatalogItem(id);
  return modelParts(item, tailoredParts(item, visitParts(item), false), fine);
}

describe('Visit models', () => {
  it('generates finite positions, UVs and normals across the catalog without editing the parts', () => {
    for (const item of CATALOG) {
      const old = JSON.stringify(item.parts);
      for (const fine of [true, false]) {
        for (const p of rendered(item.id, fine)) {
          expect(Math.min(p.w, p.d, p.h), item.id).toBeGreaterThan(0);
          if (!p.mesh) continue;
          const g = p.mesh();
          for (const name of ['position', 'normal', 'uv']) {
            const a = g.getAttribute(name);
            expect(a.count, item.id).toBe(g.getAttribute('position').count);
            expect(a.array.every(Number.isFinite), item.id).toBe(true);
          }
          if (g.index)
            expect(
              g.index.array.every((v) => v < g.getAttribute('position').count),
              item.id,
            ).toBe(true);
          g.dispose();
        }
      }
      expect(JSON.stringify(item.parts)).toBe(old);
    }
  });

  it.each([
    'corner-sofa',
    'armchair',
    'garden-lounge',
    'chair-wrap',
    'table-oval',
    'bathtub-freestanding',
    'office-chair',
    'wardrobe-open',
  ])('reduces %s geometry on low without losing its silhouette', (id) => {
    function shape(fine: boolean) {
      let triangles = 0;
      const bounds = new THREE.Box3();
      for (const p of rendered(id, fine)) {
        const g = p.mesh?.();
        if (!g) continue;
        g.computeBoundingBox();
        bounds.union(g.boundingBox!);
        triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
        g.dispose();
      }
      return { triangles, bounds };
    }
    const low = shape(false),
      full = shape(true);
    expect(low.triangles).toBeGreaterThan(0);
    expect(low.triangles).toBeLessThan(full.triangles * 0.8);
    expect(low.bounds.max.distanceTo(full.bounds.max)).toBeLessThan(0.035);
    expect(low.bounds.min.distanceTo(full.bounds.min)).toBeLessThan(0.035);
  });

  it('keeps the basin open in a mirrored and joined sink unit or kitchen run', () => {
    for (const id of ['kitchen-sink', 'kitchen-row']) {
      const base = findCatalogItem(id);
      for (const variant of [base, mirroredItem(base)])
        for (const factor of [1, 0.976]) {
          const item = joinedVariant(variant, new Set(['worktop', 'plinth']), factor);
          const parts = modelParts(item, visitParts(item), true);
          const basin = parts.find((p) => p.hollow && p.w === 50)!;
          const blocking = parts.filter(
            (p) =>
              p.shape === 'box' &&
              Math.abs(p.x - basin.x) < p.w / 2 &&
              Math.abs(p.y - basin.y) < p.d / 2 &&
              p.z + p.h > basin.z &&
              p.z < basin.z + basin.h,
          );
          expect(blocking).toHaveLength(0);
          expect(parts.filter((p) => p.mesh && p.color === C.chrome)).toHaveLength(1);
        }
    }
  });

  it('keeps repeated furniture instanced and isolates the detailed mesh from the planner', () => {
    const lib = new FurnitureLibrary();
    const seats = [0, 1].map((n) => createPlacedObject(findCatalogItem('corner-sofa'), { x: n * 350, y: 0 }));
    const plain = () => lib.build(seats, new Set()).children as THREE.InstancedMesh[];
    const signature = () => plain().map((m) => m.geometry.getAttribute('position').count);
    const original = signature();
    lib.configure({ mode: 'realistic', detailed: true, textureSize: 256, finishSize: 512 });
    const models = plain();
    for (const m of models) {
      expect(m.count).toBe(2);
      expect(m.userData[OBJECT_IDS]).toEqual(seats.map((s) => s.id));
    }
    expect(models.some((m) => m.geometry.hasAttribute('color') && m.geometry.index !== null)).toBe(true);
    expect(signature()).not.toEqual(original);
    lib.configure({ mode: 'planning', detailed: false, textureSize: 256 });
    expect(signature()).toEqual(original);
    lib.dispose();
  });

  it('saves and reloads the three additions without custom mesh data', () => {
    const project = createEmptyProject();
    const ids = ['chair-wrap', 'bench-bed', 'table-oval'];
    const objects = ids.map((id, i) => createPlacedObject(findCatalogItem(id), { x: 300 * i, y: 100 }));
    const saved = serializeProject({ ...project, floors: [{ ...project.floors[0]!, objects }] });
    expect(parseProject(saved).floors[0]!.objects.map((o) => o.catalogId)).toEqual(ids);
  });
});
