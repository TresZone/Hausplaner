import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { groundFloor } from '../model/cellar';
import { findCatalogItem } from '../catalog/catalog';
import { objectItem } from '../catalog/objectItem';
import { C } from '../catalog/parts';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import { createSampleProject } from '../model/sampleProject';
import { designedModel } from '../viewer3d/designModels';
import { FurnitureLibrary, JOINED_OBJECT_IDS } from '../viewer3d/furniture';
import { withSplash } from '../viewer3d/furnitureOptions';
import { MarbleBacks } from '../viewer3d/marble';
import { createMaterials } from '../viewer3d/materials';
import { buildFloor, disposeGroup } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

describe('details in a visit', () => {
  it('cuts the sample splashback from one slab below the window and continues the veins onto the worktop', () => {
    const floor = groundFloor(createSampleProject())!;
    const row = floor.objects.filter(o => o.design?.splash === 'marble');
    const lib = new FurnitureLibrary();
    lib.configure({ mode: 'realistic', detailed: true, textureSize: 64, finishSize: 512 });
    const group = lib.build(row, new Set(), floor);
    const backs = group.children.filter(c => c.name === 'kitchen-splash');
    expect(backs).toHaveLength(1);
    const back = backs[0] as THREE.Mesh;
    expect(new Set(back.userData[JOINED_OBJECT_IDS])).toEqual(new Set(row.map(p => p.id)));
    const ray = (x: number, y: number) =>
      new THREE.Raycaster(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1)).intersectObject(back)[0];
    expect(ray(9.28, 1.26)).toBeUndefined();
    expect(ray(9.28, 1.01)).toBeDefined();
    expect(ray(10.58, 1.26)).toBeDefined();
    const top = group.getObjectByName('kitchen-worktop')!;
    const atEdge = ray(10.29, .902)!;
    const topHit = new THREE.Raycaster(new THREE.Vector3(10.29, 1.5, atEdge.point.z + .002),
      new THREE.Vector3(0, -1, 0)).intersectObject(top)[0]!;
    expect(atEdge.uv!.distanceTo(topHit.uv!)).toBeLessThan(.004);
    expect(ray(10.29, 1.23)!.uv!.distanceTo(ray(10.89, 1.23)!.uv!)).toBeGreaterThan(.38);
    disposeGroup(group);
    lib.dispose();
  });

  it('preserves the two legs of a scaled mirrored corner and leaves real gaps between units', () => {
    const backs = new MarbleBacks();
    const unit = { ...createPlacedObject(findCatalogItem('kitchen-corner'), { x: 45, y: 62 }),
      rotation: 28, mirrored: true, design: { splash: 'marble' as const }, scale: { x: 1.25, y: .93, z: 1.1 } };
    withSplash(objectItem(unit), unit, undefined, backs);
    expect([...backs.slabs()]).toHaveLength(2);
    const straight = new MarbleBacks();
    for (const x of [0, 60, 184]) {
      const o = { ...createPlacedObject(findCatalogItem('kitchen-base'), { x, y: 10 }), design: unit.design };
      withSplash(objectItem(o), o, undefined, straight);
    }
    const slabs = [...straight.slabs()];
    expect(slabs.map(s => s.ids.length).sort()).toEqual([1, 2]);
  });

  it.each(['toilet', 'toilet-wall'])('keeps %s in its original footprint and the catalogue model in plan mode', id => {
    const item = findCatalogItem(id);
    expect(designedModel(item, item.parts, false, true)).toEqual(item.parts);
    for (const fine of [false, true]) {
      const parts = designedModel(item, item.parts, true, fine);
      expect(parts.some(p => p.color === C.water)).toBe(false);
      const shells = parts.filter(p => p.mesh);
      expect(shells).toHaveLength(3);
      for (const p of shells) {
        const g = p.mesh!();
        g.computeBoundingBox();
        const { min, max } = g.boundingBox!;
        expect(Math.max(-min.x, max.x)).toBeLessThanOrEqual(item.width / 200);
        expect(Math.max(-min.z, max.z)).toBeLessThanOrEqual(item.depth / 200);
        expect(max.y).toBeLessThan(.45);
        expect(min.y).toBeGreaterThanOrEqual(id === 'toilet-wall' ? .1 : 0);
        expect(g.getAttribute('normal').array.every(Number.isFinite)).toBe(true);
        g.dispose();
      }
    }
  });

  it.each([80, 160])('places the %i cm window fittings on the room side, independent of wall direction', width => {
    const textures = new TextureCache(), surfaces = new SurfaceMaterials(textures), materials = createMaterials();
    vi.spyOn(surfaces, 'visiting', 'get').mockReturnValue(true);
    const furniture = new FurnitureLibrary();
    for (const reverse of [false, true]) {
      const a = { x: 0, y: 0 }, b = { x: 400, y: 0 }, c = { x: 400, y: 400 }, d = { x: 0, y: 400 };
      const wall = reverse ? createWall(b, a) : createWall(a, b);
      const walls = [wall, createWall(b, c), createWall(c, d), createWall(d, a)];
      const opening = { ...createOpening('window', wall.id, 200, { width, height: 125, sillHeight: 90 }),
        frameInside: 'white' as const, frameOutside: 'black' as const };
      const floor = { ...createEmptyProject().floors[0]!, walls, rooms: reconcileRooms([], detectRooms(walls)), openings: [opening] };
      const group = buildFloor(floor, new Set(), { materials, surfaces, furniture, mode: 'realistic', maxLamps: 0, lampsOn: false });
      const frames = group.children.filter(c => c.name.startsWith('window-frames')) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
      expect(frames).toHaveLength(4);
      const handle = frames.find(mesh => mesh.material === materials.doorHandle)!;
      const bounds = new THREE.Box3().setFromObject(handle);
      expect(bounds.min.z).toBeGreaterThan(.04);
      expect(bounds.max.z).toBeGreaterThan(.11);
      expect(bounds.max.y - bounds.min.y).toBeGreaterThan(.14);
      if (width > 110) {
        expect(bounds.min.x).toBeLessThan(1.95);
        expect(bounds.max.x).toBeGreaterThan(2.05);
      } else expect(bounds.min.x).toBeGreaterThan(2.2);
      const outer = frames.find(mesh => mesh.material.name === 'door-frame-black|door')!;
      expect(new THREE.Box3().setFromObject(outer).max.z).toBeLessThan(.0001);
      expect(group.getObjectByName('window-glass:' + opening.id)).toBeDefined();
      disposeGroup(group);
    }
    furniture.dispose();
  });
});
