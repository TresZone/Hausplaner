import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { zoneOf } from '../catalog/design';
import { C } from '../catalog/parts';
import { mirroredItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import type { CatalogItem } from '../catalog/types';
import { visitParts } from '../viewer3d/appliances';
import { isFlame } from '../viewer3d/fire';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { modelParts } from '../viewer3d/modelParts';
import { renewed } from '../viewer3d/renewed';

const model = (item: CatalogItem, fine = true) => renewed(item.id, visitParts(item), fine, false);
const RENEWED = CATALOG.filter((item) => model(item));

/** The meshes as the visit draws them: bounds (cm), triangles and draw calls. */
function drawn(id: string, detailed: boolean, mirrored = false) {
  const library = new FurnitureLibrary();
  library.configure({ mode: 'realistic', finishSize: 512, textureSize: 256, detailed });
  const group = library.build([{ ...createPlacedObject(findCatalogItem(id), { x: 0, y: 0 }), elevation: 0, ...(mirrored ? { mirrored } : {}) }], new Set());
  const bounds = new THREE.Box3();
  let triangles = 0, calls = 0;
  const materials: THREE.Material[] = [];
  group.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const { geometry } = mesh as THREE.Mesh;
    calls++;
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    materials.push(mesh.material as THREE.Material);
    // The sheets of a flame need room to turn to the eye
    if ((mesh.material as THREE.Material).name === 'flames') return;
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
  });
  const result = { min: bounds.min.clone().multiplyScalar(100), max: bounds.max.clone().multiplyScalar(100), triangles, calls, materials };
  library.dispose();
  return result;
}

describe('renewed catalog models', () => {
  it('covers every group of the catalog that looked plain', () => {
    const ids = RENEWED.map((item) => item.id);
    expect(ids.length).toBeGreaterThanOrEqual(92);
    for (const id of ['car-suv', 'carport-double', 'heat-pump', 'washing-machine', 'tree', 'garden-shed', 'piano', 'wall-clock', 'ceiling-lamp', 'wall-cabinet-glass', 'balcony', 'fence-picket', 'mailbox-stand', 'bathtub', 'monitor', 'spot-rail', 'chair-cantilever', 'wardrobe', 'rack-19', 'kitchen-corner'])
      expect(ids).toContain(id);
  });

  it.each(RENEWED.map((item) => item.id))('%s fills its catalog size, stays affordable and gets simpler on weak devices', (id) => {
    const item = findCatalogItem(id);
    const fine = drawn(id, true), low = drawn(id, false);
    // Twigs may hang over the pot or the bed
    const twigs = fine.materials.some((material) => material.name === 'garden-spray') ? 16 : 0;
    for (const { min, max } of [fine, low]) {
      // Plan symbol, collisions and wall distance use the catalog size: the model may not stick out of it
      // A row of recessed spots leaves the ends of its length free
      expect(max.x - min.x).toBeGreaterThan(item.width * (id === 'downlight-row' ? 0.65 : 0.86));
      expect(Math.max(max.x, -min.x)).toBeLessThan(item.width / 2 + 3 + twigs);
      expect(Math.max(max.z, -min.z)).toBeLessThan(item.depth / 2 + 4 + twigs);
      expect(max.y).toBeGreaterThan(item.height * 0.86);
      expect(max.y).toBeLessThan(item.height + 3 + twigs);
      expect(min.y).toBeGreaterThan(-4);
    }
    expect(fine.triangles).toBeLessThan(26000);
    expect(low.triangles).toBeLessThan(11000);
    expect(low.triangles).toBeLessThan(fine.triangles);
    expect(fine.calls).toBeLessThanOrEqual(13);
  });

  it('offers the same areas for design colors as the catalog parts', () => {
    for (const item of RENEWED) {
      const zones = new Set(model(item)!.map((part) => zoneOf(item, part)));
      for (const part of item.parts) expect([...zones], item.id).toContain(zoneOf(item, part) ?? [...zones][0]);
    }
  });

  it('turns the whole model around for a mirrored object', () => {
    for (const id of ['car-small', 'wallbox', 'garden-shed', 'raised-bed']) {
      const one = drawn(id, false), other = drawn(id, false, true);
      expect(other.min.x, id).toBeCloseTo(-one.max.x, 1);
      expect(other.max.x, id).toBeCloseTo(-one.min.x, 1);
    }
    const shed = modelParts(mirroredItem(findCatalogItem('garden-shed')), findCatalogItem('garden-shed').parts, false);
    const door = shed.find((part) => part.color === C.walnut)!;
    expect(door.x).toBe(40);
  });

  it('keeps the fire of the stove and the water of the pool', () => {
    expect(model(findCatalogItem('fireplace-stove'))!.filter(isFlame)).toEqual(findCatalogItem('fireplace-stove').parts.filter(isFlame));
    expect(model(findCatalogItem('pool-round'))!.filter((part) => part.color === C.water)).toEqual(
      findCatalogItem('pool-round').parts.filter((part) => part.color === C.water));
  });

  it('draws small parts of many fixed colors with one material that takes the color from the mesh', () => {
    const { materials } = drawn('garage-shelf', true);
    const shared = materials.filter((material) => material instanceof THREE.MeshStandardMaterial && material.vertexColors
      && material.color.getHex() === 0xffffff);
    expect(shared.length).toBeGreaterThan(0);
    expect(materials.length).toBeLessThan(new Set(model(findCatalogItem('garage-shelf'))!.map((part) => part.color)).size);
  });

  it('shows the propeller of the heat pump in a real opening instead of hiding it in the housing', () => {
    for (const detailed of [true, false]) {
      const library = new FurnitureLibrary();
      library.configure({ mode: 'realistic', finishSize: 512, textureSize: 256, detailed });
      const group = library.build([{ ...createPlacedObject(findCatalogItem('heat-pump'), { x: 0, y: 0 }), elevation: 0 }], new Set());
      group.updateMatrixWorld(true);
      // Look at the unit from the front, on a circle through the middle of the blades (fan axis at x = -16, height 49.5 cm)
      const depths = Array.from({ length: 180 }, (_, i) => {
        const a = (i / 180) * Math.PI * 2;
        const ray = new THREE.Raycaster(new THREE.Vector3(-0.16 + Math.cos(a) * 0.2, 0.495 + Math.sin(a) * 0.2, 2), new THREE.Vector3(0, 0, -1));
        return ray.intersectObject(group, true)[0]!.point.z * 100;
      });
      const blades = depths.filter((z) => z > 14.2 && z < 20).length, gaps = depths.filter((z) => z <= 14.2).length;
      expect(blades).toBeGreaterThan(60);
      expect(gaps).toBeGreaterThan(20);
      library.dispose();
    }
  });

  it('puts the beads of the ventilation ducts at even distances', () => {
    for (const fine of [true, false]) {
      const beads = model(findCatalogItem('ventilation-unit'), fine)!
        .filter((part) => part.shape === 'lathe' && part.finish === 'steel' && part.h < 2 && part.x < 0 && part.y < 0).map((part) => part.z);
      expect(beads.length).toBeGreaterThanOrEqual(7);
      const steps = beads.slice(1).map((z, i) => z - beads[i]!);
      expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.01);
    }
  });

  it('shares the leaves of the hedges with trees and pots', () => {
    for (const id of ['tree', 'planter', 'raised-bed'])
      expect(drawn(id, true).materials.map((material) => material.name)).toEqual(expect.arrayContaining(['garden-crown', 'garden-spray']));
  });
});
