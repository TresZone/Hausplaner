import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem } from '../catalog/catalog';
import { availableZones, designItem, isLeg } from '../catalog/design';
import { CHAIR_ITEMS } from '../catalog/items/chairs';
import { objectItem } from '../catalog/objectItem';
import { C } from '../catalog/parts';
import { createPlacedObject } from '../catalog/placement';
import { CATALOG_GROUPS } from '../catalog/shelves';
import type { PlacedObject } from '../model/types';
import { createSampleProject } from '../model/sampleProject';
import { createSampleFurniture } from '../model/factory';
import { designedModel } from '../viewer3d/designModels';
import { modelParts } from '../viewer3d/modelParts';
import type { ModelPart } from '../viewer3d/seating';

const placed = (id: string, more: Partial<PlacedObject> = {}) => objectItem({ ...createPlacedObject(findCatalogItem(id), { x: 0, y: 0 }), ...more });
const model = (id: string, more: Partial<PlacedObject> = {}, fine = true) => { const item = placed(id, more); return designedModel(item, item.parts, true, fine); };
const sizeOf = (part: ModelPart) => { const g = part.mesh!(); g.computeBoundingBox(); const { min, max } = g.boundingBox!; return { min: min.multiplyScalar(100), max: max.multiplyScalar(100) }; };
const shelvesOf = (id: string) => CATALOG_GROUPS.flatMap((g) => g.shelves.flatMap((shelf) => shelf.sections)).filter((s) => s.items.includes(id)).map((s) => s.title);
const CHAIRS = CHAIR_ITEMS.map((item) => item.id);

describe('modern dining chairs', () => {
  it('offers six of them, each found by what people call it', () => {
    expect(CHAIRS).toHaveLength(6);
    for (const item of CHAIR_ITEMS) {
      expect(item.keywords).toContain('Esszimmerstuhl');
      expect(item.seats).toHaveLength(1);
      expect(shelvesOf(item.id)).toContain('Stühle');
    }
    expect(CHAIR_ITEMS.filter((item) => item.keywords?.includes('Freischwinger'))).toHaveLength(3);
  });

  it.each(['chair-cantilever', 'chair-cantilever-arms', 'chair-cane'])('%s swings: nothing stands below the back of its seat', (id) => {
    for (const part of model(id)) {
      const mesh = part.mesh?.(), p = mesh?.getAttribute('position');
      if (!p) continue;
      for (let i = 0; i < p.count; i++) {
        const height = p.getY(i) * 100, depth = p.getZ(i) * 100;
        if (height > 6 && height < 36) expect(depth, id).toBeGreaterThan(15);
      }
    }
  });

  it.each(CHAIRS)('%s: one sits on the cushion at the height the seat says, and the back rises behind it', (id) => {
    const scene = new THREE.Group(), seat = findCatalogItem(id).seats![0]!;
    for (const part of model(id)) if (part.mesh) scene.add(new THREE.Mesh(part.mesh(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
    const hit = (from: [number, number, number], to: [number, number, number]) =>
      new THREE.Raycaster(new THREE.Vector3(...from).multiplyScalar(0.01), new THREE.Vector3(...to)).intersectObjects(scene.children)[0]?.point.multiplyScalar(100);
    // Several tries side by side: cane has holes
    const tries = Array.from({ length: 25 }, (_, i) => 2 + i * 0.13);
    expect(Math.abs(tries.map((x) => hit([x, 120, seat.y], [0, -1, 0])).find(Boolean)!.y - seat.z), id).toBeLessThan(3);
    expect(tries.map((x) => hit([x, 70, 10], [0, 0, -1])).find(Boolean)!.z).toBeLessThan(-12);
  });

  it('takes other colors for cover and frame', () => {
    for (const id of CHAIRS) expect(availableZones(findCatalogItem(id)).length, id).toBeGreaterThanOrEqual(1);
    expect(availableZones(findCatalogItem('chair-cantilever'))).toEqual(expect.arrayContaining(['textile', 'trim']));
    expect(availableZones(findCatalogItem('chair-shell'))).toEqual(expect.arrayContaining(['textile', 'body']));
    expect(designItem(findCatalogItem('chair-cantilever'), { textile: 'moss' })).not.toBe(findCatalogItem('chair-cantilever'));
  });

  it('never stands on two sets of legs when other feet are chosen', () => {
    for (const id of ['chair-shell', 'chair-armchair', 'chair-velvet']) {
      const own = model(id).filter((p) => p.z === 0 && p.mesh && p.h > 30), chosen = model(id, { design: { legs: 'block' } });
      expect(own, id).toHaveLength(4);
      expect(chosen.filter((p) => p.z === 0 && p.mesh && p.h > 30), id).toHaveLength(0);
      expect(chosen.filter(isLeg).length, id).toBeGreaterThanOrEqual(4);
    }
  });

  it('weaves the cane in the plane of its frame, with real gaps', () => {
    const cane = model('chair-cane').filter((p) => p.color === '#dcc08f');
    expect(cane).toHaveLength(2);
    const { min, max } = sizeOf(cane[0]!);
    expect(max.y - min.y).toBeLessThan(0.5);
    expect(max.x - min.x).toBeGreaterThan(36);
    const g = cane[0]!.mesh!(), p = g.getAttribute('position'), at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(i) : i);
    let area = 0;
    for (let i = 0; i < p.count; i += 3) area += at(i + 1).sub(at(i)).cross(at(i + 2).sub(at(i))).length() / 2;
    // Both sides of all strands together cover less than both sides of a closed panel
    expect(area * 1e4).toBeLessThan(2 * 40 * 37);
  });

  it('stand at the tables of the example house and of a new one', () => {
    const ids = (project: { floors: readonly { objects: readonly PlacedObject[] }[] }) => project.floors.flatMap((f) => f.objects.map((o) => o.catalogId));
    const sample = ids(createSampleProject());
    expect(sample).not.toContain('chair');
    expect(sample.filter((id) => CHAIRS.includes(id))).toHaveLength(14);
    expect(createSampleFurniture().map((o) => o.catalogId)).toContain('chair-cantilever');
  });
});

describe('cabinets', () => {
  it('closes both leaves of a kitchen corner with the same joints, on either side and in any size', () => {
    for (const id of ['kitchen-corner', 'kitchen-corner-carousel', 'wall-cabinet-corner']) for (const mirrored of [false, true]) for (const scale of [1, 1.2]) {
      const item = placed(id, { mirrored, scale: { x: scale, y: 1, z: 1 } }), parts = modelParts(item, item.parts, true);
      const joints = parts.filter((p) => p.color === '#3a342f' && p.shape === 'box'), seal = parts.find((p) => p.color === '#3a342f' && p.shape === 'cylinder')!;
      expect(joints, id).toHaveLength(2);
      // The seal stands where the leaves meet: right in front of the one that runs along the side
      const side = item.parts.find((p) => p.color === C.offWhite && p.w < p.d)!;
      expect((seal.x - side.x) * (mirrored ? -1 : 1) * scale, id).toBeCloseTo(1.15, 5);
      for (const p of item.parts.filter((q) => q.role)) expect(parts.some((q) => q.role === p.role && Math.abs(q.x - p.x) < 1e-6 && Math.abs(q.w - p.w) < 1e-6), id).toBe(true);
    }
  });

  it('keeps the wardrobe doors inside its side panels', () => {
    const parts = model('wardrobe');
    for (const p of parts) expect(Math.abs(p.x) + p.w / 2).toBeLessThanOrEqual(100.001);
    const panels = parts.filter((p) => Math.abs(p.w - 1.8) < 1e-6), doors = parts.filter((p) => p.color === C.offWhite);
    expect(panels).toHaveLength(2);
    for (const p of doors) expect(Math.abs(p.x) + p.w / 2).toBeLessThan(98.2);
  });

  it('still takes another front for the wardrobe and keeps the mirror of the sliding one', () => {
    expect(model('wardrobe', { design: { profile: 'fluted' } }).some((p) => p.mesh)).toBe(true);
    const glass = findCatalogItem('wardrobe-sliding').parts.filter((p) => p.color === C.mirror);
    expect(model('wardrobe-sliding').filter((p) => p.color === C.mirror)).toEqual(glass);
  });

  it('plugs every patch cord into the panel and the switch', () => {
    const cords = model('rack-19').filter((p) => p.mesh);
    expect(cords.length).toBeGreaterThan(8);
    for (const cord of cords) {
      const { min, max } = sizeOf(cord);
      expect(max.y - min.y).toBeGreaterThan(8);
      // Behind the glass door
      expect(max.z).toBeLessThan(27);
    }
  });
});
