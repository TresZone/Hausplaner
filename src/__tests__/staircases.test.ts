import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import { findCatalogItem } from '../catalog/catalog';
import { CUSTOM_STAIR_ID } from '../catalog/stairs';
import type { PlacedObject, StairConfig } from '../model/types';
import { FurnitureLibrary } from '../viewer3d/furniture';

const base: StairConfig = { shape: 'straight', turn: 'left', width: 100, risers: 16, tread: 26, landingAfter: 8, landingDepth: 100, gap: 10 };
const custom = (config: Partial<StairConfig>): Partial<PlacedObject> & { catalogId: string } => ({ catalogId: CUSTOM_STAIR_ID, stair: { ...base, ...config } });

const STAIRS: Record<string, Partial<PlacedObject> & { catalogId: string }> = {
  straight: { catalogId: 'stair-straight' },
  'L left': { catalogId: 'stair-l-left' },
  'L right': { catalogId: 'stair-l-right' },
  spiral: { catalogId: 'stair-spiral' },
  'straight with landing': custom({}),
  'U left': custom({ shape: 'u', landingAfter: 7 }),
  'U right, longer second flight': custom({ shape: 'u', turn: 'right', landingAfter: 4, gap: 40 }),
  'L right, one step before the landing': custom({ shape: 'l', turn: 'right', landingAfter: 1 }),
  'open straight': custom({ construction: 'open', landingAfter: 0 }),
  'open with landing': custom({ construction: 'open' }),
  'open L': custom({ construction: 'open', shape: 'l', turn: 'right' }),
  'open U': custom({ construction: 'open', shape: 'u' }),
  storage: custom({ construction: 'storage', landingAfter: 0 }),
  'smallest values': custom({ width: 50, risers: 3, tread: 15, landingAfter: 0 }),
  'largest values': custom({ width: 250, risers: 30, tread: 45, landingAfter: 15, landingDepth: 400 }),
};

function drawn(source: Partial<PlacedObject> & { catalogId: string }, detailed: boolean, finishSize: number | undefined = 512) {
  const object: PlacedObject = { ...createPlacedObject(findCatalogItem(source.catalogId), { x: 0, y: 0 }), elevation: 0, ...source };
  const library = new FurnitureLibrary();
  library.configure({ mode: 'realistic', textureSize: 256, detailed, ...(finishSize ? { finishSize } : {}) } as Parameters<FurnitureLibrary['configure']>[0]);
  const group = library.build([object], new Set());
  group.updateMatrixWorld(true);
  let triangles = 0, calls = 0;
  group.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const { geometry } = mesh as THREE.Mesh;
    calls++;
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
  });
  const hit = (from: THREE.Vector3, to: THREE.Vector3) => new THREE.Raycaster(from, to).intersectObject(group, true)[0];
  return { item: objectItem(object), group, triangles, calls, hit, dispose: () => library.dispose() };
}

const down = new THREE.Vector3(0, -1, 0);

describe('stairs in the realistic visit', () => {
  it.each(Object.entries(STAIRS))('%s: every step is where one walks on it', (_, source) => {
    for (const detailed of [true, false]) {
      const stair = drawn(source, detailed);
      const steps = stair.item.parts.filter((part) => part.shape === 'box' && part.finish === 'wood');
      expect(steps.length).toBeGreaterThan(2);
      for (const step of steps) {
        const top = step.z + step.h;
        // Beside the middle, where two boards of a landing meet
        const hit = stair.hit(new THREE.Vector3((step.x + 3) / 100, top / 100 + 0.08, (step.y + 3) / 100), down);
        expect(hit!.point.y * 100).toBeCloseTo(top, 1);
      }
      stair.dispose();
    }
  });

  it.each(Object.entries(STAIRS))('%s: stays inside its place in the plan and affordable', (_, source) => {
    const fine = drawn(source, true), low = drawn(source, false);
    for (const { group, item } of [fine, low]) {
      const box = new THREE.Box3().setFromObject(group);
      expect(Math.max(box.max.x, -box.min.x) * 100).toBeLessThan(item.width / 2 + 5.5);
      expect(Math.max(box.max.z, -box.min.z) * 100).toBeLessThan(item.depth / 2 + 1);
      expect(box.min.y * 100).toBeGreaterThan(-0.01);
      expect(box.max.y * 100).toBeLessThan(item.height + 0.5);
    }
    expect(fine.triangles).toBeLessThan(16000);
    expect(low.triangles).toBeLessThan(fine.triangles);
    expect(low.triangles).toBeLessThan(8000);
    expect(fine.calls).toBeLessThanOrEqual(4);
    fine.dispose();
    low.dispose();
  });

  it('closes the sides of a solid stair without a gap, also where it turns', () => {
    for (const name of ['straight', 'L left', 'L right', 'straight with landing', 'U left', 'U right, longer second flight']) {
      const stair = drawn(STAIRS[name]!, true);
      const steps = stair.item.parts.filter((part) => part.shape === 'box');
      const { width, depth } = stair.item;
      // Rays through the middle of the lowest step's height, from all four sides, wherever steps reach that side
      for (let along = -0.49; along < 0.495; along += 0.01)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const x = dx ? -dx * width : along * width, y = dy ? -dy * depth : along * depth;
          const wall = steps.filter((p) => (dx ? Math.abs(y - p.y) < p.d / 2 - 4 : Math.abs(x - p.x) < p.w / 2 - 4))
            .map((p) => (dx ? p.x * dx - p.w / 2 : p.y * dy - p.d / 2));
          if (!wall.length) continue;
          const hit = stair.hit(new THREE.Vector3(x / 100, 0.05, y / 100), new THREE.Vector3(dx, 0, dy))!;
          const at = (dx ? hit.point.x * dx : hit.point.z * dy) * 100;
          expect(at - Math.min(...wall), `${name} ${along.toFixed(2)} ${dx} ${dy}`).toBeLessThan(5);
        }
      stair.dispose();
    }
  });

  it('puts a tread of the spiral stair under every point of its railing', () => {
    const stair = drawn(STAIRS.spiral!, true);
    const [side] = stair.item.stair!.railingSides;
    for (const point of side!.slice(1, -1)) {
      const hit = stair.hit(new THREE.Vector3(point.x / 100, point.z / 100 + 0.08, point.y / 100), down);
      expect(hit!.point.y * 100).toBeCloseTo(point.z, 1);
    }
    stair.dispose();
  });

  it('gives the cupboard under the stair a door with a handle in the free side', () => {
    const { item, hit, dispose } = drawn(STAIRS.storage!, true);
    const leaf = item.parts.find((part) => part.shape === 'box' && part.finish === 'paint')!;
    const from = (y: number, z: number) => hit(new THREE.Vector3(2, z / 100, y / 100), new THREE.Vector3(-1, 0, 0))!.point.x * 100;
    const side = item.width / 2;
    // The stile stands out from the panel, the handle further
    const stile = from(leaf.y - leaf.d / 2 + 3, 60), panel = from(leaf.y, 60);
    expect(stile).toBeGreaterThan(side);
    expect(panel).toBeLessThan(stile);
    const handle = item.parts.find((part) => part.shape === 'box' && part.finish === 'metal')!;
    expect(from(handle.y, handle.z + handle.h / 2)).toBeGreaterThan(side + 3);
    dispose();
  });
});
